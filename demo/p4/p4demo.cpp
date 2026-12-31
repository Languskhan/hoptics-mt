// Browser demo of the Hoptics P4 Console (CrowPanel Advanced 10.1"): the console's real screen code (hoptics-p4
// main/ui*.cpp, theme, fonts, map, 3D terrain) on LVGL 9.3, with the console's own simulator stand-ins for the radio,
// Wi-Fi and storage (hoptics-p4 firmware/tools/sim/src, everything made up). Same calls as the other Try page
// modules: hx_init, hx_frame, hx_fb, hx_touch, hx_key, plus hx_scroll (mouse wheel), hx_dirty (skip unchanged
// frames), hx_backlight (the console dims itself) and hx_restart (the console asked to restart). No network, no files: it can only draw into its own memory.
// MIT licence.
#include <stdint.h>
#include <string.h>
#include <time.h>
#include "lvgl.h"
#include "ui.h"
#include "hw.h"
#include "ui_int.h"
#include "theme.h"
#include "nvs.h"
#include "sim.h"
#include "tz.h"

#define EXPORT(n) extern "C" __attribute__((export_name(n)))
#define W 1024
#define H 600
static uint16_t s_fb[W * H];
static uint8_t s_draw[2][W * 100 * 2];             // partial render buffers, like the console (1/6 of the screen)
static lv_point_t s_pt;
static bool s_down, s_latch, s_dirty, s_started;
static uint64_t s_base;                            // g_sim_ms when the visitor's clock read 0
static uint32_t s_last;
extern "C" uint8_t sim_backlight(void);
extern "C" void sim_nvs_set_u8(const char *ns, const char *k, uint8_t v);

// ---- the clock: WebAssembly has no time zones, so the console's local time is the visitor's own offset
uint32_t hx_demo_boot_unix = 1797427800u;          // sim.h's SIM_UNIX_AT_BOOT points here (see build.sh)
static long s_off;                                 // seconds east of UTC
extern "C" struct tm *hx_localtime_r(const time_t *t, struct tm *out) { time_t x = *t + s_off; return gmtime_r(&x, out); }
extern "C" time_t hx_mktime(struct tm *tm) { return timegm(tm) - s_off; }
extern "C" void hx_tzset(void) {}                  // the console's zone setting: the demo keeps the visitor's own

static uint32_t tick_cb(void) { return (uint32_t)g_sim_ms; }
static void flush_cb(lv_display_t *d, const lv_area_t *a, uint8_t *px) {
    int w = lv_area_get_width(a);
    for (int y = a->y1; y <= a->y2; y++) memcpy(&s_fb[y * W + a->x1], px + (size_t)(y - a->y1) * w * 2, (size_t)w * 2);
    s_dirty = true;
    lv_display_flush_ready(d);
}
// a tap shorter than one frame still reaches LVGL as a press: s_latch holds it down for one read
static void read_cb(lv_indev_t *, lv_indev_data_t *d) {
    d->point = s_pt;
    d->state = (s_down || s_latch) ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
    s_latch = false;
}
static void step(uint32_t ms) { for (uint32_t t = 0; t < ms; t += 5) { g_sim_ms += 5; lv_timer_handler(); } }

EXPORT("hx_init") int hx_init(int theme, int w, int h, uint32_t seed, int tzHours) {
    (void)seed;
    if (s_started || w != W || h != H || tzHours < -12 || tzHours > 14) return 0;
    s_started = true;
    s_off = (long)tzHours * 3600;
    // the console starts 5 h after "boot" plus a minute of warm-up; make that land on the visitor's real time now
    time_t now = time(NULL);
    if (now > 1700000000) hx_demo_boot_unix = (uint32_t)now - (uint32_t)(SIM_BOOT_MS / 1000) - 70;
    sim_nvs_set_u8("hxui", "theme2", (uint8_t)(theme >= 0 && theme < hx_theme_count() ? theme : 0));
    tz_boot();
    sim_data_init();
    lv_init();
    lv_tick_set_cb(tick_cb);
    lv_display_t *d = lv_display_create(W, H);
    lv_display_set_color_format(d, LV_COLOR_FORMAT_RGB565);
    lv_display_set_buffers(d, s_draw[0], s_draw[1], sizeof s_draw[0], LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(d, flush_cb);
    lv_indev_t *in = lv_indev_create();
    lv_indev_set_type(in, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(in, read_cb);
    lv_indev_set_display(in, d);
    ui_start();
    hw_backlight(ui_saved_brightness());
    // a minute of made-up traffic so the rates and strips have data: big steps, few redraws
    for (int i = 0; i < 280; i++) { g_sim_ms += 250; lv_timer_handler(); }
    lv_refr_now(NULL);
    s_base = g_sim_ms;
    return 1;
}

EXPORT("hx_fb") uint16_t *hx_fb(void) { return s_fb; }

// esp_restart() (see build.sh): the console can't reboot inside WebAssembly, so it raises a flag and the page starts a
// fresh module with the saved theme. hx_restart returns that theme + 1 once, else 0.
static int s_restart;
extern "C" void hx_demo_restart(void) { s_restart = hx_theme_saved() + 1; }
EXPORT("hx_restart") int hx_restart(void) { int r = s_restart; s_restart = 0; return r; }

EXPORT("hx_frame") int hx_frame(uint32_t ms) {
    if (!s_started || ms <= s_last) return 0;
    uint32_t d = ms - s_last;
    if (d > 200) d = 200;                         // a hidden tab doesn't fast-forward minutes of traffic
    s_last = ms;
    step(d);
    return 1;
}

// 1 if the screen changed since the last call (the page then copies it to the canvas)
EXPORT("hx_dirty") int hx_dirty(void) { bool v = s_dirty; s_dirty = false; return v; }
EXPORT("hx_backlight") int hx_backlight(void) { return sim_backlight(); }

EXPORT("hx_touch") void hx_touch(int x, int y, int down) {
    s_pt.x = x < 0 ? 0 : x >= W ? W - 1 : x;
    s_pt.y = y < 0 ? 0 : y >= H ? H - 1 : y;
    if (down && !s_down) s_latch = true;
    s_down = down != 0;
}

// the mouse wheel: scroll whatever scrollable thing is under the pointer
EXPORT("hx_scroll") void hx_scroll(int x, int y, int dy) {
    if (!s_started) return;
    lv_point_t p = {x, y};
    lv_obj_t *o = lv_indev_search_obj(lv_layer_top(), &p);
    if (!o || o == lv_layer_top()) o = lv_indev_search_obj(lv_screen_active(), &p);
    for (; o; o = lv_obj_get_parent(o))
        if (lv_obj_has_flag(o, LV_OBJ_FLAG_SCROLLABLE) && (lv_obj_get_scroll_top(o) > 0 || lv_obj_get_scroll_bottom(o) > 0)) {
            int32_t by = dy > 0 ? -(dy < lv_obj_get_scroll_bottom(o) ? dy : lv_obj_get_scroll_bottom(o))
                                : (-dy < lv_obj_get_scroll_top(o) ? -dy : lv_obj_get_scroll_top(o));
            if (by) lv_obj_scroll_by(o, 0, by, LV_ANIM_ON);
            return;
        }
}

// the visitor's keyboard types into the field the on-screen keyboard is open for (same key numbers as the other demos)
EXPORT("hx_key") void hx_key(uint32_t k) {
    lv_obj_t *ta = s_kb && !lv_obj_has_flag(s_kb, LV_OBJ_FLAG_HIDDEN) ? lv_keyboard_get_textarea(s_kb) : NULL;
    if (!ta) return;
    if (k == 0x110007) lv_textarea_delete_char(ta);                       // backspace
    else if (k == 0x110004) lv_obj_send_event(s_kb, LV_EVENT_READY, NULL); // enter
    else if (k == 0x110005) lv_obj_send_event(s_kb, LV_EVENT_CANCEL, NULL); // escape
    else if (k >= 0x20 && k < 0x110000 && !(k >= 0xD800 && k < 0xE000)) {
        char u[5] = {0};
        if (k < 0x80) u[0] = (char)k;
        else if (k < 0x800) { u[0] = (char)(0xC0 | k >> 6); u[1] = (char)(0x80 | (k & 63)); }
        else if (k < 0x10000) { u[0] = (char)(0xE0 | k >> 12); u[1] = (char)(0x80 | ((k >> 6) & 63)); u[2] = (char)(0x80 | (k & 63)); }
        else { u[0] = (char)(0xF0 | k >> 18); u[1] = (char)(0x80 | ((k >> 12) & 63)); u[2] = (char)(0x80 | ((k >> 6) & 63)); u[3] = (char)(0x80 | (k & 63)); }
        lv_textarea_add_text(ta, u);
    }
}
