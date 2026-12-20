#include <jni.h>
static JavaVM *vm;
static jclass backendClass;
static jmethodID protectMethod;
JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *v, void *reserved) {
    JNIEnv *env;
    if ((*v)->GetEnv(v, (void **)&env, JNI_VERSION_1_6) != JNI_OK) return JNI_ERR;
    jclass c = (*env)->FindClass(env, "org/amnezia/awg/backend/GoBackend");
    if (!c) return JNI_ERR;
    backendClass = (*env)->NewGlobalRef(env, c);
    if (!backendClass) return JNI_ERR;
    protectMethod = (*env)->GetStaticMethodID(env, backendClass, "protectCarrier", "(I)Z");
    if (!protectMethod) return JNI_ERR;
    vm = v;
    return JNI_VERSION_1_6;
}
int sleekProtect(int fd) {
    if (!vm) return 0;
    JNIEnv *env;
    jint rc = (*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6);
    if (rc == JNI_EDETACHED) {
        if ((*vm)->AttachCurrentThread(vm, &env, NULL) != JNI_OK) return 0;
    } else if (rc != JNI_OK) return 0;
    int ok = (*env)->CallStaticBooleanMethod(env, backendClass, protectMethod, fd);
    if ((*env)->ExceptionCheck(env)) {
        (*env)->ExceptionClear(env);
        ok = 0;
    }
    if (rc == JNI_EDETACHED) (*vm)->DetachCurrentThread(vm);
    return ok;
}
