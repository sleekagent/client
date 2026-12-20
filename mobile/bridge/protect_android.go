package main

// int sleekProtect(int);
import "C"

func protectSocket(fd uintptr) bool { return C.sleekProtect(C.int(fd)) == 1 }
