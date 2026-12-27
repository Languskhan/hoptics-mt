// Browser demo only (forced-included in the console's sources by build.sh): WebAssembly has no time zones, so the
// console's local-time calls go to p4demo.cpp, which uses the visitor's own offset. MIT licence.
#pragma once
#include <time.h>
#ifdef __cplusplus
extern "C" {
#endif
struct tm *hx_localtime_r(const time_t *t, struct tm *out);
time_t hx_mktime(struct tm *tm);
void hx_tzset(void);
#ifdef __cplusplus
}
#endif
