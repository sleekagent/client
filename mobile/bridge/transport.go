// The VPN always encrypts packets before transmission. Each approved gateway has its own peer key.
package main

import (
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io"
	"net"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/amnezia-vpn/amneziawg-go/v3/conn"
	"github.com/amnezia-vpn/amneziawg-go/v3/device"
)

type carrier struct {
	*conn.StdNetBind
	address, name string
	routes        [2]*carrier
	key, endpoint string
	change        sync.Mutex
	index         atomic.Uint32
	header        []byte
	dev           atomic.Pointer[device.Device]
	current       atomic.Pointer[run]
}
type run struct {
	ctx                  context.Context
	cancel               context.CancelFunc
	bridge               atomic.Pointer[stream]
	mu                   sync.Mutex
	path, state, problem string
	attempts, switches   int
}
type stream struct {
	net.Conn
	outbound chan []byte
	endpoint atomic.Pointer[string]
}

var routePattern = regexp.MustCompile(`^([0-9.]+):(443|[0-9]{5}),([a-zA-Z0-9.-]{1,253}),([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}),([0-9.]+):([0-9]{5})$`)

func newCarrier(config string) (*carrier, string) {
	b := &carrier{StdNetBind: conn.NewStdNetBind().(*conn.StdNetBind)}
	line, rest, _ := strings.Cut(config, "\n")
	if !strings.HasPrefix(line, "sleek=") {
		return b, config
	}
	parts := strings.Split(line[6:], ";")
	backup := len(parts) == 5 && parts[4] == "backup"
	if backup {
		parts = parts[:4]
	}
	if len(parts) == 4 {
		for i := 0; i < 2; i++ {
			route, key := parts[2*i], parts[2*i+1]
			m := routePattern.FindStringSubmatch(route)
			if m == nil || !regexp.MustCompile("^[0-9a-f]{64}$").MatchString(key) || m[1] != m[5] {
				return b, "invalid=1\n"
			}
			endpoint := m[5] + ":" + m[6]
			if i == 0 && (!strings.Contains("\n"+rest+"\n", "\npublic_key="+key+"\n") || !strings.Contains("\n"+rest+"\n", "\nendpoint="+endpoint+"\n")) {
				return b, "invalid=1\n"
			}
			path, conf := newCarrier("sleek=" + route + "\nendpoint=" + endpoint + "\n")
			if conf == "invalid=1\n" {
				return b, conf
			}
			path.key = key
			path.endpoint = endpoint
			b.routes[i] = path
		}
		if b.routes[0].key == b.routes[1].key || strings.Split(b.routes[0].address, ":")[0] == strings.Split(b.routes[1].address, ":")[0] {
			return b, "invalid=1\n"
		}
		if backup {
			rest = strings.Replace(rest, "public_key="+b.routes[0].key, "public_key="+b.routes[1].key, 1)
			rest = strings.Replace(rest, "endpoint="+b.routes[0].endpoint, "endpoint="+b.routes[1].endpoint, 1)
			b.index.Store(1)
		}
		return b, rest
	}
	m := routePattern.FindStringSubmatch(line[6:])
	if m == nil {
		return b, "invalid=1\n"
	}
	// Never allow a fallback descriptor to replace the configured VPN destination.
	if !strings.Contains("\n"+rest+"\n", "\nendpoint="+m[5]+":"+m[6]+"\n") {
		return b, "invalid=1\n"
	}
	ip, e := netip.ParseAddr(m[1])
	dest, d := netip.ParseAddr(m[5])
	port, _ := strconv.Atoi(m[2])
	udp, _ := strconv.Atoi(m[6])
	if e != nil || d != nil || !ip.Is4() || !dest.Is4() || !ip.IsGlobalUnicast() || !dest.IsGlobalUnicast() || ip.IsPrivate() || dest.IsPrivate() || (port != 443 && (port < 20000 || port > 29999)) || udp < 20000 || udp > 29999 || !strings.Contains(m[3], ".") || net.ParseIP(m[3]) != nil {
		return b, "invalid=1\n"
	}
	id, _ := hex.DecodeString(strings.ReplaceAll(m[4], "-", ""))
	b.address = net.JoinHostPort(m[1], m[2])
	b.name = m[3]
	// VLESS v0, no extensions, UDP, fixed peer port and IPv4.
	h := append([]byte{0}, id...)
	h = append(h, 0, 2, byte(udp>>8), byte(udp), 1)
	b.header = append(h, dest.AsSlice()...)
	return b, rest
}
func (b *carrier) Open(port uint16) ([]conn.ReceiveFunc, uint16, error) {
	f, p, err := b.StdNetBind.Open(port)
	if err != nil {
		return f, p, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	r := &run{ctx: ctx, cancel: cancel, state: "waiting", path: "udp", problem: "none"}
	b.current.Store(r)
	packets := make(chan delivery)
	go b.manage(r, packets)
	if b.address != "" || b.routes[0] != nil {
		f = append(f, func(bufs [][]byte, sizes []int, eps []conn.Endpoint) (int, error) {
			for {
				select {
				case <-ctx.Done():
					return 0, net.ErrClosed
				case v := <-packets:
					if len(v.data) > len(bufs[0]) || v.source != r.bridge.Load() {
						continue
					}
					ep, e := b.ParseEndpoint(v.ep)
					if e != nil {
						continue
					}
					sizes[0] = copy(bufs[0], v.data)
					eps[0] = ep
					return 1, nil
				}
			}
		})
	}
	return f, p, nil
}

type delivery struct {
	data   []byte
	ep     string
	source *stream
}

func (b *carrier) Close() error {
	if r := b.current.Swap(nil); r != nil {
		r.cancel()
		if s := r.bridge.Swap(nil); s != nil {
			s.Close()
		}
	}
	return b.StdNetBind.Close()
}
func (b *carrier) Send(bufs [][]byte, ep conn.Endpoint) error {
	r := b.current.Load()
	if r == nil {
		return net.ErrClosed
	}
	s := r.bridge.Load()
	if s == nil {
		return b.StdNetBind.Send(bufs, ep)
	}
	addr := ep.DstToString()
	s.endpoint.Store(&addr)
	for _, packet := range bufs {
		if len(packet) == 0 || len(packet) > 65535 {
			return io.ErrShortBuffer
		}
		frame := make([]byte, len(packet)+2)
		binary.BigEndian.PutUint16(frame, uint16(len(packet)))
		copy(frame[2:], packet)
		select {
		case s.outbound <- frame:
		case <-r.ctx.Done():
			return net.ErrClosed
		default:
			return io.ErrShortBuffer
		}
	}
	return nil
}
func (b *carrier) dial(ctx context.Context) (*stream, string) {
	d := net.Dialer{Timeout: 6 * time.Second, Control: func(_, _ string, c syscall.RawConn) error {
		ok := false
		if err := c.Control(func(fd uintptr) { ok = protectSocket(fd) }); err != nil || !ok {
			return errors.New("protection unavailable")
		}
		return nil
	}}
	raw, e := d.DialContext(ctx, "tcp4", b.address)
	if e != nil {
		return nil, "connect"
	}
	stop := context.AfterFunc(ctx, func() { raw.Close() })
	defer stop()
	t := tls.Client(raw, &tls.Config{ServerName: b.name, MinVersion: tls.VersionTLS13})
	raw.SetDeadline(time.Now().Add(7 * time.Second))
	if t.HandshakeContext(ctx) != nil {
		raw.Close()
		return nil, "tls"
	}
	if _, e = t.Write(b.header); e != nil {
		raw.Close()
		return nil, "header"
	}
	raw.SetDeadline(time.Time{})
	return &stream{Conn: t, outbound: make(chan []byte, 128)}, "none"
}
func (s *stream) pump(ctx context.Context, out chan<- delivery, done chan<- struct{}) {
	defer close(done)
	defer s.Close()
	child, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() {
		defer s.Close()
		for {
			select {
			case <-child.Done():
				return
			case frame := <-s.outbound:
				s.SetWriteDeadline(time.Now().Add(8 * time.Second))
				if _, err := s.Write(frame); err != nil {
					return
				}
			}
		}
	}()
	var h [2]byte
	s.SetReadDeadline(time.Now().Add(35 * time.Second))
	if _, e := io.ReadFull(s, h[:]); e != nil || h[0] != 0 || h[1] != 0 {
		return
	}
	for {
		s.SetReadDeadline(time.Now().Add(185 * time.Second))
		if _, e := io.ReadFull(s, h[:]); e != nil {
			return
		}
		n := int(binary.BigEndian.Uint16(h[:]))
		if n == 0 || n > 16384 {
			return
		}
		packet := make([]byte, n)
		if _, e := io.ReadFull(s, packet); e != nil {
			return
		}
		if ep := s.endpoint.Load(); ep != nil {
			select {
			case out <- delivery{packet, *ep, s}:
			case <-child.Done():
				return
			}
		}
	}
}

// Ask the existing peer to reauthenticate after a path change. Its own
// handshake rate limits still apply. Never recycle a previous session's peer.
func (b *carrier) probe(r *run, cfg string) {
	_, tail, ok := strings.Cut(cfg, "public_key=")
	if !ok {
		return
	}
	value, _, _ := strings.Cut(tail, "\n")
	var key device.NoisePublicKey
	if key.FromHex(value) != nil {
		return
	}
	if peer := b.dev.Load().LookupPeer(key); peer != nil && b.current.Load() == r && r.ctx.Err() == nil {
		_ = peer.SendHandshakeInitiation(false)
	}
}

// Replace only the VPN peer. Do not recreate the TUN or change app policy.
func (b *carrier) rotate(r *run) bool {
	if b.routes[0] == nil {
		return false
	}
	b.change.Lock()
	defer b.change.Unlock()
	if r.ctx.Err() != nil || b.current.Load() != r {
		return false
	}
	next := 1 - b.index.Load()
	path := b.routes[next]
	cfg := "replace_peers=true\npublic_key=" + path.key + "\nendpoint=" + path.endpoint + "\nallowed_ip=0.0.0.0/0\nallowed_ip=::/0\npersistent_keepalive_interval=25\n"
	if b.dev.Load().IpcSet(cfg) != nil {
		return false
	}
	b.index.Store(next)
	b.probe(r, cfg)
	return true
}
func (b *carrier) manage(r *run, out chan<- delivery) {
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	var done chan struct{}
	var seen string
	last := time.Now()
	wait := 14 * time.Second
	backoff := 14 * time.Second
	defer func() {
		if s := r.bridge.Swap(nil); s != nil {
			s.Close()
		}
	}()
	for {
		select {
		case <-r.ctx.Done():
			return
		case <-tick.C:
		case <-done:
		}
		if r.ctx.Err() != nil {
			return
		}
		dev := b.dev.Load()
		if dev == nil {
			continue
		}
		cfg, err := dev.IpcGet()
		if err != nil {
			if done != nil {
				select {
				case <-done:
					done = nil
				default:
				}
			}
			continue
		}
		_, tail, ok := strings.Cut(cfg, "last_handshake_time_sec=")
		if !ok {
			continue
		}
		stamp, _, _ := strings.Cut(tail, "\n")
		r.mu.Lock()
		if stamp != "0" && stamp != "" && stamp != seen {
			sec, parseErr := strconv.ParseInt(stamp, 10, 64)
			if parseErr != nil || time.Unix(sec, 0).Before(last.Truncate(time.Second)) {
				seen = stamp
				r.mu.Unlock()
				continue
			}
			seen = stamp
			last = time.Now()
			wait = 185 * time.Second
			backoff = 14 * time.Second
			r.state = "handshake"
			if r.attempts == 0 {
				r.problem = "none"
			}
		}
		closed := false
		select {
		case <-done:
			closed = true
		default:
		}
		if !closed && time.Since(last) < wait {
			r.mu.Unlock()
			continue
		}
		r.state = "waiting"
		if b.address == "" && b.routes[0] == nil {
			r.problem = "timeout"
			r.mu.Unlock()
			continue
		}
		if s := r.bridge.Swap(nil); s != nil {
			s.SetDeadline(time.Now())
			s.Close()
			done = nil
			r.path = "udp"
			r.switches++
			r.problem = "timeout"
			if closed {
				r.problem = "stream"
			}
			last = time.Now()
			wait = backoff
			backoff = min(backoff*2, 2*time.Minute)
			r.mu.Unlock()
			if b.rotate(r) {
				seen = ""
				wait = 14 * time.Second
			} else {
				b.probe(r, cfg)
			}
			continue
		}
		r.attempts++
		r.problem = "timeout"
		r.state = "dialing"
		r.mu.Unlock()
		path := b
		if b.routes[0] != nil {
			path = b.routes[b.index.Load()]
		}
		s, reason := path.dial(r.ctx)
		// A slow UDP handshake can complete while a TCP dial is pending.
		if newer, e := dev.IpcGet(); e == nil {
			_, val, found := strings.Cut(newer, "last_handshake_time_sec=")
			next, _, _ := strings.Cut(val, "\n")
			if found && next != stamp && next != "0" {
				if s != nil {
					s.Close()
				}
				continue
			}
		}
		if r.ctx.Err() != nil {
			if s != nil {
				s.Close()
			}
			return
		}
		r.mu.Lock()
		last = time.Now()
		r.state = "waiting"
		if s == nil {
			r.problem = reason
			wait = backoff
			backoff = min(backoff*2, 2*time.Minute)
			r.mu.Unlock()
			if b.rotate(r) {
				seen = ""
				r.mu.Lock()
				r.switches++
				r.mu.Unlock()
			}
			continue
		}
		r.bridge.Store(s)
		done = make(chan struct{})
		go s.pump(r.ctx, out, done)
		r.path = "vless"
		r.switches++
		wait = 35 * time.Second
		r.mu.Unlock()
		b.probe(r, cfg)
	}
}
func report(dev *device.Device) string {
	b, ok := dev.Bind().(*carrier)
	if !ok {
		return ""
	}
	r := b.current.Load()
	if r == nil {
		return ""
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	name := r.path
	if b.index.Load() == 1 {
		name += "2"
	}
	return "\nsleek_status=" + name + "," + r.state + "," + r.problem + "," + strconv.Itoa(r.attempts) + "," + strconv.Itoa(r.switches) + "\n"
}
