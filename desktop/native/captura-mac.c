// Saca una ventana propia de las capturas de pantalla en Mac, con la misma función del sistema que usa
// Chromium (components/remote_cocoa/app_shim/native_widget_ns_window_bridge.mm). No está documentada por
// Apple: se busca al usarla y, si un macOS futuro no la trae, devuelve false y no pasa nada más.
#include <CoreFoundation/CoreFoundation.h>
#include <CoreGraphics/CoreGraphics.h>
#include <dlfcn.h>
#include <node_api.h>
#include <stdbool.h>
#include <stdint.h>

typedef uint32_t (*MainConnection)(void);
typedef CGError (*SetExcludeShape)(uint32_t cid, long wid, CFTypeRef region);
typedef CFTypeRef (*RegionWithRect)(CGRect rect);

static bool excluir(long wid, double ancho, double alto, bool activa) {
  MainConnection conexion = (MainConnection)dlsym(RTLD_DEFAULT, "CGSMainConnectionID");
  SetExcludeShape poner = (SetExcludeShape)dlsym(RTLD_DEFAULT, "CGSSetWindowCaptureExcludeShape");
  RegionWithRect region = (RegionWithRect)dlsym(RTLD_DEFAULT, "CGRegionCreateWithRect");
  if (!conexion || !poner || !region) return false;
  CFTypeRef forma = activa ? region(CGRectMake(0, 0, ancho, alto)) : NULL;
  if (activa && !forma) return false;
  CGError error = poner(conexion(), wid, forma);
  if (forma) CFRelease(forma);
  return error == kCGErrorSuccess;
}

static napi_value Excluir(napi_env env, napi_callback_info info) {
  size_t n = 4;
  napi_value a[4], salida;
  int64_t wid = 0;
  double ancho = 0, alto = 0;
  bool activa = false, ok = false;
  if (napi_get_cb_info(env, info, &n, a, NULL, NULL) == napi_ok && n == 4 && napi_get_value_int64(env, a[0], &wid) == napi_ok &&
      napi_get_value_double(env, a[1], &ancho) == napi_ok && napi_get_value_double(env, a[2], &alto) == napi_ok &&
      napi_get_value_bool(env, a[3], &activa) == napi_ok && wid > 0) {
    ok = excluir((long)wid, ancho, alto, activa);
  }
  napi_get_boolean(env, ok, &salida);
  return salida;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "excluir", NAPI_AUTO_LENGTH, Excluir, NULL, &fn);
  napi_set_named_property(env, exports, "excluir", fn);
  return exports;
}
