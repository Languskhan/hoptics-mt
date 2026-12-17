// Browser demo only: device-ui's own LVGL settings, run without an operating system (one thread, LVGL's timers driven
// by the page). MIT licence.
#pragma once
#include HX_DUI_LV_CONF
#undef LV_USE_OS
#define LV_USE_OS LV_OS_NONE
