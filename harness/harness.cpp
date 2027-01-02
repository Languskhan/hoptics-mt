// Host harness: renders HopticsUI into an in-memory RGB565 display with fake mesh data and writes
// one PPM screenshot per screen.
//   ./harness                       240x320 portrait (Heltec kits) into shots/
//   ./harness 320x240 shots_320x240 landscape (T-Deck Plus, ThinkNode M9) into its own folder
#define private public
#include "graphics/view/TFT/HopticsUI.h"
#undef private
#include "graphics/view/TFT/HopticsBoard.h"
#include "graphics/view/TFT/HopticsReport.h"
#include "graphics/view/TFT/HopticsReach.h"
#include "lvgl.h"
#include <thread>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <string>
#include <unistd.h>
#include <sys/stat.h>

// HopticsMore.inc (its own helpers, checked at the end of main)
std::string b64Encode(const uint8_t *d, size_t n, bool url);
int b64Decode(const char *s, uint8_t *out, size_t max);

static int WD = 240, HT = 320;
static std::string outDir = "shots";
static uint16_t fb[320 * 320];
static uint32_t fakeMs = 0;
static int flushes = 0; // areas sent to the "panel"
static bool cutStrip = false; // lose rows 35-53 on the way, as the M9's shared bus did

static void flush_cb(lv_display_t *disp, const lv_area_t *area, uint8_t *px)
{
    const uint16_t *src = (const uint16_t *)px;
    for (int y = area->y1; y <= area->y2; y++)
        for (int x = area->x1; x <= area->x2; x++, src++)
            if (!cutStrip || y < 35 || y > 53)
                fb[y * WD + x] = *src;
    flushes++;
    lv_display_flush_ready(disp);
}
static uint32_t tick_cb(void) { return fakeMs; }

static HopticsUI *gui = nullptr;

// let the map worker finish (tiles come from local files here), then pick up its picture
static void settleMap(void)
{
    for (int i = 0; i < 2000 && !hoptics::TileMap::get().idle(); i++)
        usleep(1000);
    usleep(3000);
    if (gui) {
        gui->mapNoteTick = 0;
        gui->service();
    }
}

static void pump(int ms)
{
    for (int i = 0; i < ms; i += 10) {
        fakeMs += 10;
        lv_timer_handler();
        if (gui)
            gui->service();
    }
    lv_refr_now(NULL);
}

// Virtual keyboard and trackball, read by LVGL like real indevs: a keypad (T-Deck Plus / ThinkNode M9
// keyboard) and an encoder (T-Deck trackball, which device-ui's EncoderInputDriver reports as turns for
// up/down and LV_KEY_DOWN / LV_KEY_UP keys for left/right).
struct InEv {
    uint32_t key;
    int diff;
    bool pressed;
};
static std::deque<InEv> kbdQ, encQ;
static uint32_t kbdLast = 0, encLast = 0;
static void kbd_read(lv_indev_t *, lv_indev_data_t *d)
{
    if (!kbdQ.empty()) {
        kbdLast = kbdQ.front().key;
        d->state = kbdQ.front().pressed ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
        kbdQ.pop_front();
        d->continue_reading = !kbdQ.empty();
    } else
        d->state = LV_INDEV_STATE_RELEASED;
    d->key = kbdLast;
}
static void enc_read(lv_indev_t *, lv_indev_data_t *d)
{
    if (!encQ.empty()) {
        const InEv &e = encQ.front();
        encLast = e.key ? e.key : encLast;
        d->enc_diff = (int16_t)e.diff;
        d->state = e.pressed ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
        encQ.pop_front();
        d->continue_reading = !encQ.empty();
    } else
        d->state = LV_INDEV_STATE_RELEASED;
    d->key = encLast;
}

static std::deque<InEv> touchQ;
static lv_point_t touchAt{};
static void touch_read(lv_indev_t *, lv_indev_data_t *d) // key = x, diff = y
{
    if (!touchQ.empty()) {
        touchAt = {(int32_t)touchQ.front().key, (int32_t)touchQ.front().diff};
        d->state = touchQ.front().pressed ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
        touchQ.pop_front();
    } else
        d->state = LV_INDEV_STATE_RELEASED;
    d->point = touchAt;
}

static void pump(int ms);
static void tap(lv_obj_t *o) // a finger on the middle of an object
{
    lv_area_t a;
    lv_obj_get_coords(o, &a);
    const uint32_t x = (uint32_t)(a.x1 + a.x2) / 2;
    const int y = (a.y1 + a.y2) / 2;
    touchQ.push_back({x, y, true});
    touchQ.push_back({x, y, true});
    touchQ.push_back({x, y, false});
    pump(150);
}
static void key(uint32_t k, int times = 1) // press and release on the keyboard
{
    for (int i = 0; i < times; i++) {
        kbdQ.push_back({k, 0, true});
        kbdQ.push_back({k, 0, false});
        pump(80);
    }
}
static void type(const char *text)
{
    for (const char *c = text; *c; c++)
        key((uint8_t)*c);
}
static void turn(int steps) // trackball up (-) / down (+)
{
    encQ.push_back({0, steps, false});
    pump(80);
}
static void ball(uint32_t k) // trackball press (LV_KEY_ENTER) or left / right (LV_KEY_DOWN / LV_KEY_UP)
{
    encQ.push_back({k, 0, true});
    encQ.push_back({k, 0, false});
    pump(80);
}

static void shot(const char *name);
static void kshot(const char *name) // after keys: let scroll-into-view animations finish first
{
    pump(400);
    shot(name);
}
// Settings shows one category page at a time: open the one holding o, then scroll o into view
static void setView(HopticsUI &ui, lv_obj_t *o, lv_anim_enable_t anim)
{
    if (lv_obj_has_flag(ui.setOv, LV_OBJ_FLAG_HIDDEN))
        ui.openSettings();
    for (int i = 0; i < HopticsUI::SI_COUNT; i++)
        for (lv_obj_t *p = o; p; p = lv_obj_get_parent(p))
            if (p == ui.setPage[i]) {
                if (ui.setCat != i)
                    ui.showSettingsPage(i);
                lv_obj_update_layout(ui.setOv);
                lv_obj_scroll_to_view_recursive(o, anim);
                return;
            }
}

static void shot(const char *name)
{
    settleMap();
    lv_obj_invalidate(lv_screen_active());
    lv_refr_now(NULL);
    std::string path = outDir + "/" + name + ".ppm";
    FILE *f = fopen(path.c_str(), "wb");
    fprintf(f, "P6\n%d %d\n255\n", WD, HT);
    for (int i = 0; i < WD * HT; i++) {
        uint16_t c = fb[i];
        uint8_t rgb[3] = {(uint8_t)(((c >> 11) & 0x1f) * 255 / 31), (uint8_t)(((c >> 5) & 0x3f) * 255 / 63),
                          (uint8_t)((c & 0x1f) * 255 / 31)};
        fwrite(rgb, 1, 3, f);
    }
    fclose(f);
    printf("wrote %s\n", path.c_str());
}

// panning: a drag over tiles already drawn copies kept tiles, it doesn't read and decode them again
static int panCheck(void)
{
    auto &tm = hoptics::TileMap::get();
    const int16_t w = 320, h = 240;
    tm.buffer(w, h);
    auto waitIdle = [&] {
        for (int i = 0; i < 600 && !tm.idle(); i++)
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
    };
    hoptics::TileMap::hostSetOnline(true);
    hoptics::MapView a;
    a.z = 12, a.ox = 263163 - w / 2, a.oy = 397728 - h / 2, a.w = w, a.h = h, a.style = hoptics::MapStyle::Dark;
    tm.request(a);
    waitIdle();
    const uint32_t d0 = tm.decodes();
    int pf = 0;
    hoptics::MapView v = a;
    for (int step = 0; step < 20; step++) { // a 200 px drag and back, 20 px at a time
        const int32_t dx = step < 10 ? 20 : -20;
        v.ox += dx;
        tm.shiftAndRequest(-dx, 0, v);
        waitIdle();
    }
    const uint32_t d1 = tm.decodes();
    pf += d1 - d0 > 3; // at most the one new column of tiles the drag uncovered
    tm.request(a);
    waitIdle();
    pf += tm.decodes() != d1; // back where it started: nothing decoded
    printf("map panning: %u decodes for a 200 px drag and back, %d failed checks\n", (unsigned)(d1 - d0), pf);
    return pf ? 1 : 0;
}

// a theme's name as it goes in a file name: "Field Ops" -> fieldops
static std::string themeFile(int t)
{
    std::string f;
    for (const char *p = hoptics::THEME_NAMES[t]; *p; p++)
        if (isalnum((unsigned char)*p))
            f += (char)tolower((unsigned char)*p);
    return f;
}
// the saved number: 0 to 3 keep what they always meant, every pick comes back, and nothing else is out of range
static bool themeNumbers(void)
{
    using namespace hoptics;
    bool ok = themeFromSaved(0) == TH_HOPTICS && themeFromSaved(1) == TH_EPAPER && themeFromSaved(2) == TH_NIGHTRED && themeFromSaved(3) == TH_AMBER;
    for (int t = 0; t < TH_COUNT; t++)
        ok = ok && themeFromSaved(themeToSaved(t)) == t;
    for (uint32_t v : {4u, 9u, 10u + TH_COUNT, 255u, 0x7fffffffu, 0xffffffffu})
        ok = ok && themeFromSaved(v) == TH_HOPTICS;
    return ok && themeToSaved(-1) == 0 && themeToSaved(TH_COUNT) == 0;
}

int main(int argc, char **argv)
{
    if (argc > 1 && sscanf(argv[1], "%dx%d", &WD, &HT) != 2) {
        fprintf(stderr, "usage: %s [WxH] [out dir]\n", argv[0]);
        return 2;
    }
    if (WD * HT > (int)(sizeof(fb) / sizeof(fb[0])))
        return 2;
    if (argc > 2)
        outDir = argv[2];
    printf("theme numbers: %d failed checks\n", themeNumbers() ? 0 : 1);
    setenv("TZ", "PST8PDT", 1);
    lv_init();
    lv_tick_set_cb(tick_cb);
    lv_display_t *d = lv_display_create(WD, HT);
    static uint16_t buf[320 * 40]; // partial render buffer: 40 lines
    lv_display_set_buffers(d, buf, NULL, WD * 40 * sizeof(uint16_t), LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(d, flush_cb);

    // street map: stand-in tiles from make_test_tiles.py instead of the internet, saved tiles in a scratch dir
    // scratch files go under $HARNESS_TMP (default /tmp), so two checkouts can render at the same time
    const char *tmp = getenv("HARNESS_TMP") ? getenv("HARNESS_TMP") : "/tmp";
    const std::string cache = std::string(tmp) + "/hm-harness", tiles = std::string(tmp) + "/tilesrc";
    system(("rm -rf '" + cache + "'").c_str());
    hoptics::TileMap::hostSetup(cache.c_str(), tiles.c_str());
    HopticsUI ui;
    gui = &ui;
    uint32_t now = 1795999000; // late Nov 2026
    ui.setTime(now);
    ui.createBootScreen("2.8.3.e42ae67");
    ui.setBootStatus("Syncing 47 nodes...");
    pump(400);
    shot("00_boot");

    const uint32_t me = 0xa1b2c3d4;
    ui.setMyNode(me);
    ui.upsertNode(me, 0, now, "BLF1", "Bluffs V4 Kit", 0, true, false, 110);
    ui.updatePosition(me, 398000000, -896500000, 70);
    ui.updateMetrics(me, 87, 4.02f, 14.6f, 2.3f);
    ui.setChannel(0, "", true);
    ui.setChannel(1, "Hikers", true);
    ui.setChannel(2, "Ops", true);
    ui.setRadio(1, "US", 0, "LongFast", true, 3, 27, 906.875f);
    ui.setDeviceRole(0);
    ui.setUiConfig(153, 30, true);
    ui.setDeviceInfo("2.8.3.e42ae67", 110, true, true);
    ui.setBluetoothEnabled(false);
    ui.setConnected(true);
    ui.setNetwork(true, true, (192) | (168 << 8) | (1 << 16) | (57u << 24), true, -58);

    struct N {
        uint32_t num;
        const char *s, *l;
        uint8_t role;
        int hops;
        int rssi;
        float snr;
        int batt;
        int32_t lat, lon;
        int ago;
    } ns[] = {
        {0x11aa2201, "RDGE", "Ridge Repeater", 2, 0, -78, 9.5f, 101, 398750000, -894650000, 40},
        {0x11aa2202, "FLSM", "Lake Node", 0, 0, -96, 4.25f, 72, 397850000, -895550000, 95},
        {0x11aa2203, "AUBN", "Ridge East", 11, 1, 0, 0, 101, 400050000, -894550000, 300},
        {0x11aa2204, "OVL1", "Home Base", 0, 0, -61, 11.0f, 100, 397840000, -896150000, 12},
        {0x11aa2205, "TRK7", "Trail Tracker 7", 5, 2, 0, 0, 34, 0, 0, 1800},
        {0x11aa2206, "WX01", "Weather Station", 6, 1, 0, 0, 58, 397550000, -897350000, 600},
        {0x11aa2207, "\xF0\x9F\x93\xA1", "Rooftop \xF0\x9F\x93\xA1 Gateway", 2, 0, -104, -6.5f, 101, 397450000, -896850000, 150},
        {0x11aa2208, "CAMP", "Camp Kit", 0, 3, 0, 0, 12, 0, 0, 5400},
        {0x11aa2209, "RSVL", "Hilltop North", 0, 2, 0, 0, 80, 398550000, -896750000, 2400},
        {0x11aa220a, "GRLD", "Mobile Unit", 1, 1, 0, 0, 66, 0, 0, 900},
        {0x11aa220b, "c3f1", "", 0, -1, 0, 0, 255, 0, 0, 40000},
    };
    for (auto &n : ns) {
        ui.upsertNode(n.num, 0, now - n.ago, n.s, n.l, n.role, true, false, 0);
        if (n.hops == 0)
            ui.updateSignal(n.num, n.rssi, n.snr);
        else
            ui.updateHops(n.num, n.hops);
        if (n.batt != 255)
            ui.updateMetrics(n.num, n.batt, 3.9f, 8.0f, 1.0f);
        if (n.lat)
            ui.updatePosition(n.num, n.lat, n.lon, 120);
    }
    // a few SNR samples for the detail chart
    float snrs[] = {6, 7.5f, 5, 9, 10, 8.25f, 9.5f, 11, 9, 9.5f};
    for (float s : snrs)
        ui.updateSignal(0x11aa2201, -80 + (int)s, s);

    ui.buildMainScreen();
    lv_screen_load(ui.mainScreen);

    // environment: telemetry settings, 5.5 h of 5-minute history, then live readings below
    ui.setEnvConfig(false, 3600, false);
    auto envAt = [](int minutesAgo) {
        HopticsUI::EnvReading r;
        float x = minutesAgo / 60.0f;
        r.temp = 22.4f - 1.6f * sinf(x * 0.55f) - 0.04f * x * x;
        r.hum = 46.0f + 5.0f * sinf(x * 0.4f + 1.0f);
        r.press = 1013.1f + 0.62f * x;
        return r;
    };
    for (int i = 66; i > 0; i--) {
        HopticsUI::EnvReading r = envAt(60 + i * 5);
        float v[3] = {r.temp, r.hum, r.press};
        ui.envPush(v);
    }
    {
        HopticsUI::EnvReading w;
        w.temp = 11.6f;
        w.hum = 71.0f;
        w.press = 1012.4f;
        ui.updateEnvironment(0x11aa2206, w);
        ui.nodePtr(0x11aa2206)->envTime = now - 420;
        HopticsUI::EnvReading g;
        g.temp = 8.2f;
        g.hum = 58.0f;
        ui.updateEnvironment(0x11aa2201, g);
        ui.nodePtr(0x11aa2201)->envTime = now - 1500;
        HopticsUI::EnvReading o;
        o.temp = 18.9f;
        o.hum = 49.0f;
        o.press = 1014.0f;
        ui.updateEnvironment(0x11aa2204, o);
        ui.nodePtr(0x11aa2204)->envTime = now - 2700;
    }

    // simulate an hour of history, minute by minute
    uint32_t t = now - 3600;
    ui.lastMinute = t;
    srand(7);
    for (int m = 0; m < 60; m++) {
        ui.updateEnvironment(me, envAt(60 - m));
        int pk = 3 + (rand() % 7) + (m > 40 ? 6 : 0);
        for (int p = 0; p < pk; p++) {
            const N &n = ns[rand() % 10];
            static const uint16_t ports[] = {3, 4, 67, 67, 5, 1, 3, 70, 71, 67};
            uint16_t port = ports[rand() % 10];
            int8_t hops = n.hops;
            ui.onPacket(n.num, 0xffffffff, port, hops, hops == 0 ? n.rssi + (rand() % 9) - 4 : 0,
                        hops == 0 ? n.snr + ((rand() % 7) - 3) * 0.5f : 0, t + p, false);
        }
        ui.lastChUtil = 9 + (rand() % 8) + (m > 40 ? 8 : 0);
        ui.lastAirUtil = 1.5f + (rand() % 20) / 10.0f;
        t += 60;
        ui.tick(t);
    }
    ui.updateMetrics(me, 87, 4.02f, 18.4f, 2.6f);
    // final fresh packets
    ui.onPacket(0x11aa2204, 0xffffffff, 1, 0, -61, 11.0f, now - 12, false);
    ui.onPacket(0x11aa2201, 0xffffffff, 67, 0, -78, 9.5f, now - 40, false);
    ui.onPacket(0x11aa2203, 0xffffffff, 3, 1, 0, 0, now - 64, false);
    ui.onPacket(0x11aa2207, me, 5, 0, -104, -6.5f, now - 70, false);
    ui.onPacket(0x11aa2209, 0xffffffff, 4, 0, 0, 0, now - 90, true);
    ui.onPacket(0x11aa2205, 0xffffffff, 3, 0, 0, 0, now - 30, true);
    ui.onPacket(0x11aa2208, 0xffffffff, 1, 0, 0, 0, now - 20, true);

    // messages
    ui.addMessage(1, 0x11aa2204, now - 1500, "Net check-in tonight at 8 on Hikers", 0, 0, true);
    ui.addMessage(1, 0x11aa2201, now - 1400, "Ridge copies, solar at 100%", 0, 0, true);
    ui.addMessage(1, me, now - 1300, "Hoptics checking in from home base \xF0\x9F\x91\x8B", 11, 4, true);
    ui.addMessage(1, 0x11aa2203, now - 600, "Ridge East here, 2 hops but solid", 0, 7, true);
    ui.addMessage(0, 0x11aa2202, now - 3000, "anyone near the lake?", 0, 7, true);
    ui.addMessage(0x11aa2204, 0x11aa2204, now - 200, "Want to test range from the overlook tomorrow?", 0, 7, true);
    ui.addMessage(0x11aa2204, me, now - 120, "Yes! I'll bring the V4 kit", 12, 2, true);
    // reach check: MQTT gateways uploaded our channel message (id 11); the DM (id 12) got no copies back
    hoptics::Reach::get().track(11, 1, now - 1300, "Hoptics checking in from home base \xF0\x9F\x91\x8B");
    hoptics::Reach::get().track(12, 0x11aa2204, now - 120, "Yes! I'll bring the V4 kit");
    {
        struct { const char *gw; uint8_t start, limit; } echoes[] = {
            {"!11aa2201", 3, 3}, {"!11aa2205", 3, 3}, {"!11aa2202", 3, 2}, {"!7c3a91f2", 3, 2}, {"!0be1d004", 3, 2},
            {"!11aa2203", 3, 1}, {"!5a7720c1", 3, 1}, {"!9e02aa11", 3, 1}, {"!44c1b2e0", 3, 1}, {"!11aa2208", 3, 0},
            {"!c0ffee01", 3, 0}, {"!3b8d0a77", 0, 0}, {"!11aa2201", 3, 2}, // the last one: same gateway again, counted once
        };
        for (auto &e : echoes)
            hoptics_mqtt_echo(11, e.gw, e.start, e.limit, false);
        hoptics_mqtt_echo(11, "!11aa2200", 3, 3, true); // this radio uploaded it too
    }
    ui.tick(now);

    ui.selectTab(HopticsUI::T_HOME);
    pump(300);
    { lv_mem_monitor_t mon; lv_mem_monitor(&mon); printf("LVGL mem used: %u KB of %u KB (max %u KB, frag %u%%)\n", (unsigned)((mon.total_size-mon.free_size)/1024), (unsigned)(mon.total_size/1024), (unsigned)(mon.max_used/1024), (unsigned)mon.frag_pct); }
    shot("01_home");
    lv_obj_scroll_to_y(ui.pages[HopticsUI::T_HOME], 200, LV_ANIM_OFF);
    shot("01b_home_scrolled");
    lv_obj_scroll_to_y(ui.pages[HopticsUI::T_HOME], 0, LV_ANIM_OFF);

    ui.selectTab(HopticsUI::T_LIVE);
    shot("02_live");
    ui.selectTab(HopticsUI::T_CHAT);
    shot("03_chats");
    ui.selectTab(HopticsUI::T_NODES);
    shot("04_nodes");
    ui.selectTab(HopticsUI::T_STATS);
    shot("05_stats");
    lv_obj_scroll_to_y(ui.pages[HopticsUI::T_STATS], 230, LV_ANIM_OFF);
    shot("05b_stats_scrolled");
    lv_obj_scroll_to_y(ui.pages[HopticsUI::T_STATS], 600, LV_ANIM_OFF);
    shot("05c_stats_bottom");

    ui.selectTab(HopticsUI::T_LIVE);
    ui.liveFilter = HopticsUI::LF_MQTT;
    ui.refreshLive();
    shot("02b_live_mqtt");
    ui.liveFilter = HopticsUI::LF_ALL;

    ui.selectTab(HopticsUI::T_MAP);
    pump(50);
    shot("11_map");
    ui.onPacket(0x11aa2201, 0xffffffff, 67, 0, -78, 9.5f, now, false);
    ui.onPacket(0x11aa2209, 0xffffffff, 3, 2, 0, 0, now, false);
    ui.onPacket(0x11aa2206, 0xffffffff, 67, 1, 0, 0, now, true);
    pump(350);
    shot("11b_map_pings");
    pump(2000);
    { // Settings > Map > Distance rings: off hides all of them, on shows them again
        auto seen = [&] {
            int n = 0;
            for (auto *r : ui.mapRings)
                n += !lv_obj_has_flag(r, LV_OBJ_FLAG_HIDDEN);
            for (auto *r : ui.mapRingLbl)
                n += !lv_obj_has_flag(r, LV_OBJ_FLAG_HIDDEN);
            return n;
        };
        const int on = seen();
        ui.setMapRings(false);
        shot("11c_map_no_rings");
        const int off = seen();
        ui.setMapRings(true);
        const bool ok = on > 0 && off == 0 && seen() == on;
        printf("%s distance rings: %d shown, %d when off, %d back on\n", ok ? "ok  " : "FAIL", on, off, seen());
        if (!ok)
            return 1;
    }
    // street level, then drag
    for (int i = 0; i < 4; i++) {
        ui.mapZ++;
        ui.mapCX *= 2;
        ui.mapCY *= 2;
    }
    ui.mapUserZoom = true;
    ui.refreshMap();
    shot("12_map_street");
    ui.mapCommitPan(-70, 45);
    shot("13_map_dragged");
    { // Settings > Map > Map type: Topo shows its own tiles, keeps them apart from the street map's, and Street comes back
        auto &tm = hoptics::TileMap::get();
        const std::string dir = std::string(getenv("HARNESS_TMP") ? getenv("HARNESS_TMP") : "/tmp") + "/hm-harness/hmap/" + std::to_string(ui.mapZ + 32);
        auto kept = [&] { struct stat st; return stat(dir.c_str(), &st) == 0; };
        auto pic = [&] { return std::vector<uint16_t>(fb, fb + WD * HT); };
        auto differ = [](const std::vector<uint16_t> &a, const std::vector<uint16_t> &b) {
            int n = 0;
            for (size_t i = 0; i < a.size(); i++)
                n += a[i] != b[i];
            return n;
        };
        shot("13_map_dragged");
        const auto street = pic();
        const bool early = kept(); // nothing may be asked of the topo server before it is picked
        ui.setMapTopo(true);
        shot("13b_map_topo");
        const auto topo = pic();
        const hoptics::MapStatus ts = tm.status();
        const bool own = kept();
        ui.setMapTopo(false);
        shot("13_map_dragged");
        const int back = differ(street, pic());
        const bool ok = !early && own && ts.need > 0 && ts.shown == ts.need && differ(street, topo) > WD * HT / 8 && back < 500;
        printf("%s topo map: %u of %u tiles, %d pixels from the street map, %d once back\n", ok ? "ok  " : "FAIL", ts.shown, ts.need, differ(street, topo), back);
        if (!ok)
            return 1;
    }
    // a zoom level with nothing saved while Wi-Fi is off
    hoptics::TileMap::hostSetOnline(false);
    ui.mapZ++;
    ui.mapCX *= 2;
    ui.mapCY *= 2;
    ui.refreshMap();
    shot("14_map_offline");
    hoptics::TileMap::hostSetOnline(true);
    pump(100);
    shot("14b_map_back_online");
    // Fit again for the theme shots
    ui.mapUserZoom = false;
    ui.mapUserPan = false;
    ui.mapFit();
    ui.refreshMap();
    {
        hoptics::MapStatus ms = hoptics::TileMap::get().status();
        printf("map: need %u shown %u pending %u saved %u tiles %u KB z=%d\n", ms.need, ms.shown, ms.pending, ms.savedTiles,
               ms.savedKB, ui.mapZ);
    }

    ui.openChat(1);
    pump(100);
    shot("06_chat");
    ui.showKeyboard(ui.chatInput);
    lv_textarea_set_text(ui.chatInput, "On my way");
    pump(100);
    shot("07_chat_keyboard");
    ui.hideKeyboard();
    ui.closeChat();

    ui.openNode(0x11aa2201);
    pump(100);
    shot("08_node");
    ui.showTraceRoute(0x11aa2201, "BLF1 > OVL1 (11.0 dB) > RDGE (9.5 dB)\nback: RDGE > OVL1 > BLF1");
    lv_obj_scroll_to_y(lv_obj_get_child(ui.nodeOv, 1), 300, LV_ANIM_OFF);
    shot("08b_node_scrolled");
    ui.closeNode();

    // environment: detail page, a node that shares readings, the Settings card, the waiting state
    ui.openEnv();
    pump(50);
    shot("51_env_detail");
    lv_obj_scroll_to_y(lv_obj_get_child(ui.envOv, 1), 260, LV_ANIM_OFF);
    pump(20);
    shot("51b_env_detail_pressure");
    lv_obj_scroll_to_y(lv_obj_get_child(ui.envOv, 1), 2000, LV_ANIM_OFF);
    pump(20);
    shot("51c_env_detail_mesh");
    ui.openNode(0x11aa2206);
    pump(50);
    shot("52_node_env");
    ui.closeNode();
    ui.closeEnv();
    ui.openSettings();
    pump(20);
    setView(ui, ui.setEnvCorrNote, LV_ANIM_OFF);
    lv_obj_scroll_by(lv_obj_get_child(ui.setOv, 1), 0, -40, LV_ANIM_OFF);
    ui.stepEnvCorr(-1);
    ui.stepEnvCorr(-1);
    ui.stepEnvCorr(-1);
    pump(20);
    shot("53_settings_sensors");
    setView(ui, ui.setEnvEveryDd, LV_ANIM_OFF);
    lv_obj_scroll_by(lv_obj_get_child(ui.setOv, 1), 0, -60, LV_ANIM_OFF);
    pump(20);
    shot("53b_settings_sharing");
    ui.closeSettings();
    {
        HopticsUI::EnvReading saved = ui.envNow;
        ui.envNow = HopticsUI::EnvReading();
        ui.selectTab(HopticsUI::T_HOME);
        pump(20);
        shot("54_home_env_waiting");
        ui.envNow = saved;
        ui.envDirty = 0xff;
        ui.selectTab(HopticsUI::T_HOME);
    }

    ui.openSettings();
    pump(100);
    shot("09_settings");
    ui.showSettingsPage(HopticsUI::SI_RADIO);
    pump(20);
    shot("09b_settings_radio");
    ui.closeSettings();

    ui.selectTab(HopticsUI::T_HOME);
    ui.addMessage(0x11aa2202, 0x11aa2202, now, "Heading out to the lake, anyone on?", 0, 0, false);
    pump(100);
    shot("10_toast");
    pump(6000);

    std::string js;
    ui.buildSnapshotJson(js);
    FILE *jf = fopen((outDir + "/snapshot.json").c_str(), "w");
    fwrite(js.data(), 1, js.size(), jf);
    fclose(jf);
    printf("snapshot %zu bytes\n", js.size());

    // every theme, the same five screens: the website's theme comparison uses these
    for (int t = 0; t < hoptics::TH_COUNT; t++) {
        ui.setTheme(t);
        ui.selectTab(HopticsUI::T_HOME);
        pump(100);
        shot((std::string("20_home_") + themeFile(t)).c_str());
        ui.selectTab(HopticsUI::T_LIVE);
        pump(50);
        shot((std::string("25_live_") + themeFile(t)).c_str());
        ui.selectTab(HopticsUI::T_STATS);
        lv_obj_scroll_to_y(ui.pages[HopticsUI::T_STATS], 0, LV_ANIM_OFF);
        pump(20);
        shot((std::string("21_stats_") + themeFile(t)).c_str());
        ui.selectTab(HopticsUI::T_MAP);
        pump(50);
        shot((std::string("22_map_") + themeFile(t)).c_str());
        ui.openChat(1);
        lv_textarea_set_text(ui.chatInput, "");
        pump(50);
        shot((std::string("23_chat_") + themeFile(t)).c_str());
        ui.closeChat();
    }
    ui.setTheme(0);
    ui.selectTab(HopticsUI::T_HOME);
    ui.updatePosition(me, 397950000, -895650000, 80); // drive into the next town -> "Now in" pop-up
    pump(50);
    shot("30_city_popup");
    lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
    ui.openNode(0x11aa2201);
    pump(50);
    shot("31_node_city");
    ui.closeNode();
    // first-boot wizard (fresh node: no region)
    ui.wizardShown = false;
    ui.region = 0;
    ui.maybeShowWizard();
    pump(50);
    shot("32_wizard_region");
    ui.wizardStep(1);
    pump(50);
    shot("33_wizard_name");
    // typing the long name on the on-screen keyboard: the field must stay in sight above the keyboard
    ui.showKeyboard(ui.wizLong);
    lv_textarea_set_text(ui.wizLong, "Bluffs Hilltop Kit");
    pump(50);
    shot("33b_wizard_name_typing");
    ui.showKeyboard(ui.wizShort);
    pump(50);
    shot("33c_wizard_short_typing");
    ui.hideKeyboard();
    pump(20);
    ui.wizardStep(2);
    pump(50);
    shot("34_wizard_theme");
    lv_obj_add_flag(ui.wizOv, LV_OBJ_FLAG_HIDDEN);
    ui.setTheme(hoptics::TH_EPAPER);
    ui.openSettings();
    pump(50);
    shot("24_settings_epaper");
    ui.setTheme(0);
    ui.hasBluetooth = true;
    ui.setBluetoothEnabled(true, 482913);
    ui.setNetwork(true, true, 0x05000a0a, true, -58);
    ui.setWifiConfig("HomeWiFi", true);
    ui.setLnaMode(3);
    ui.setGpsMode(2); // "not present" as left by a stock build: the switch shows on boards with GPS
    ui.openSettings();
    pump(20);
    setView(ui, ui.setLnaDd, LV_ANIM_OFF);
    pump(20);
    shot("43_settings_lna");
    if (!lv_obj_has_flag(ui.setGpsRow, LV_OBJ_FLAG_HIDDEN)) { // boards with a GPS receiver
        setView(ui, ui.setGpsSw, LV_ANIM_OFF);
        pump(20);
        shot("43b_settings_gps");
    }
    { // Radio settings (Meshtastic 2.8 region rules): presets per region, a region change keeps a legal preset,
      // ham bands only in licensed mode, licensed mode asks twice
        int sentRegion = -1, sentPreset = -1, sentLic = -1, presetSet = -1;
        uint32_t sentSlot = 99;
        ui.cbs.setRegion = [&](int r, int p, uint32_t s) { sentRegion = r; sentPreset = p; sentSlot = s; };
        ui.cbs.setPreset = [&](int p) { presetSet = p; };
        ui.cbs.setLicensed = [&](bool on) { sentLic = on; };
        int rfails = 0;
        auto rexpect = [&](bool ok, const char *what) {
            printf("%s radio: %s\n", ok ? "ok  " : "FAIL", what);
            rfails += !ok;
        };
        auto toastHas = [&](const char *t) { return !lv_obj_has_flag(ui.toast, LV_OBJ_FLAG_HIDDEN) && strstr(lv_label_get_text(ui.toastLabel), t); };
        auto pickRegion = [&](int code) {
            for (uint32_t i = 0; i < lv_dropdown_get_option_count(ui.setRegionDd); i++) {
                lv_dropdown_set_selected(ui.setRegionDd, i);
                char b[64];
                lv_dropdown_get_selected_str(ui.setRegionDd, b, sizeof(b));
                const char *want = code == 29 ? "EU_866" : code == 3 ? "EU_868" : code == 35 ? "ITU2_70CM" : code == 1 ? "US -" : "Unset";
                if (strstr(b, want) == b || (code == 0 && !strcmp(b, "Unset")))
                    break;
            }
            lv_obj_send_event(ui.setRegionDd, LV_EVENT_VALUE_CHANGED, nullptr);
            pump(20);
        };
        auto opts = [&]() { return std::string(lv_dropdown_get_options(ui.setPresetDd)); };
        ui.setLicensed(false);
        ui.setRadio(0, "UNSET", 0, "LongFast", true, 3, 0, 0);
        ui.openSettings();
        pump(20);
        rexpect(opts() == "Pick a region first" && lv_obj_has_state(ui.setPresetDd, LV_STATE_DISABLED), "no region: preset waits for one");
        setView(ui, ui.setPresetDd, LV_ANIM_OFF);
        pump(20);
        shot("09c_settings_radio_unset");
        pickRegion(1); // US picked for the first time on the device: Long Turbo, as Meshtastic 2.8 does
        rexpect(sentRegion == 1 && sentPreset == 9, "first US pick: Long Turbo");
        ui.setRadio(1, "US", 16, "MediumTurbo", true, 3, 27, 920.25f);
        pump(20);
        rexpect(!lv_obj_has_state(ui.setPresetDd, LV_STATE_DISABLED) && opts().find("Medium Turbo") != std::string::npos &&
                    opts().find("Lite") == std::string::npos && opts().find("Tiny") == std::string::npos,
                "US: the 10 presets the firmware allows");
        size_t n = 1;
        for (char c : opts())
            n += c == '\n';
        rexpect(n == 10, "US: exactly 10 presets");
        pickRegion(29); // EU_866 does not allow Medium Turbo: the region change carries its default, Lite Fast
        rexpect(sentRegion == 29 && sentPreset == 10 && toastHas("Region set"), "region change picks a legal preset");
        ui.setRadio(1, "US", 4, "MediumFast", true, 3, 27, 913.125f);
        sentRegion = sentPreset = -1;
        pickRegion(3); // EU_868 allows Medium Fast: kept
        rexpect(sentRegion == 3 && sentPreset == 4, "region change keeps an allowed preset");
        ui.setRadio(1, "US", 4, "MediumFast", true, 3, 27, 913.125f);
        sentRegion = -1;
        pickRegion(35); // a ham band, not licensed: refused, dropdown back on US
        char b[64];
        lv_dropdown_get_selected_str(ui.setRegionDd, b, sizeof(b));
        rexpect(sentRegion == -1 && toastHas("Licensed ham mode") && strstr(b, "US") == b, "ham band needs licensed mode");
        rexpect(!lv_obj_has_state(ui.setPresetDd, LV_STATE_DISABLED), "preset dropdown enabled once a region is set");
        pump(300);
        shot("09d_settings_radio_ham_refused");
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_state(ui.setHamSw, LV_STATE_CHECKED); // first flip: asks
        lv_obj_send_event(ui.setHamSw, LV_EVENT_VALUE_CHANGED, nullptr);
        pump(20);
        rexpect(sentLic == -1 && !lv_obj_has_state(ui.setHamSw, LV_STATE_CHECKED) && toastHas("Flip again"), "licensed: first flip asks");
        setView(ui, ui.setHamSw, LV_ANIM_OFF);
        pump(20);
        shot("09e_settings_licensed_ask");
        lv_obj_add_state(ui.setHamSw, LV_STATE_CHECKED); // second flip within 5 s: on
        lv_obj_send_event(ui.setHamSw, LV_EVENT_VALUE_CHANGED, nullptr);
        pump(20);
        rexpect(sentLic == 1 && ui.licensed, "licensed: second flip turns it on");
        pickRegion(35);
        rexpect(sentRegion == 35 && sentPreset == 13, "licensed: ham band allowed, Narrow Slow");
        ui.setRadio(35, "ITU2_70CM", 13, "NarrowSlow", true, 3, 27, 420.03f);
        pump(20);
        rexpect(opts() == "Narrow Fast\nNarrow Slow", "ham 70 cm: the narrow presets");
        lv_obj_remove_state(ui.setHamSw, LV_STATE_CHECKED); // off: no question
        lv_obj_send_event(ui.setHamSw, LV_EVENT_VALUE_CHANGED, nullptr);
        pump(20);
        rexpect(sentLic == 0 && !ui.licensed, "licensed: off at once");
        { // Tap to wake: shown on touch screens, saved through the callback
            int sentTap = -1;
            ui.cbs.setTapWake = [&](bool on) { sentTap = on; };
            ui.setTapWake(true, true);
            ui.openSettings();
            pump(20);
            rexpect(!lv_obj_has_flag(ui.setTapWakeRow, LV_OBJ_FLAG_HIDDEN) && lv_obj_has_state(ui.setTapWakeSw, LV_STATE_CHECKED),
                    "tap to wake: shown and on");
            lv_obj_remove_state(ui.setTapWakeSw, LV_STATE_CHECKED);
            lv_obj_send_event(ui.setTapWakeSw, LV_EVENT_VALUE_CHANGED, nullptr);
            pump(20);
            rexpect(sentTap == 0 && !ui.tapWake, "tap to wake: off is saved");
            lv_obj_add_state(ui.setTapWakeSw, LV_STATE_CHECKED);
            lv_obj_send_event(ui.setTapWakeSw, LV_EVENT_VALUE_CHANGED, nullptr);
            pump(20);
            rexpect(sentTap == 1, "tap to wake: back on");
            setView(ui, ui.setTapWakeSw, LV_ANIM_OFF);
            pump(20);
            shot("09i_settings_tap_wake");
            ui.setTapWake(true, false);
            ui.openSettings();
            pump(20);
            rexpect(lv_obj_has_flag(ui.setTapWakeRow, LV_OBJ_FLAG_HIDDEN), "tap to wake: hidden without a touch screen");
            ui.setTapWake(true, true);
            ui.cbs.setTapWake = nullptr;
            ui.openSettings();
            pump(20);
        }
        { // Storage: the SD card and Files over Wi-Fi (the code shows with the address)
            int filesOn = -1;
            ui.cbs.sdInfo = [](uint64_t &t, uint64_t &u) { t = 31914983424ull; u = 2147483648ull; return true; };
            ui.cbs.setFiles = [&](bool on) { filesOn = on; ui.setFilesCode(on ? 48213 : 0); };
            ui.setNetwork(true, true, 0x0500000a, false, -60); // 10.0.0.5
            ui.openSettings();
            pump(20);
            rexpect(!lv_obj_has_flag(ui.setSdCard, LV_OBJ_FLAG_HIDDEN) && strstr(lv_label_get_text(ui.setSdInfo), "31.9 GB"),
                    "storage: card size shown");
            lv_obj_add_state(ui.setFilesSw, LV_STATE_CHECKED);
            lv_obj_send_event(ui.setFilesSw, LV_EVENT_VALUE_CHANGED, nullptr);
            pump(20);
            rexpect(filesOn == 1 && strstr(lv_label_get_text(ui.setFilesInfo), "http://10.0.0.5/hoptics/files") &&
                        strstr(lv_label_get_text(ui.setFilesInfo), "048213"),
                    "files over Wi-Fi: address and code");
            setView(ui, ui.setFilesInfo, LV_ANIM_OFF);
            pump(300);
            shot("09j_settings_storage_files");
            ui.setFilesCode(0); // timed out on the radio
            pump(20);
            rexpect(!lv_obj_has_state(ui.setFilesSw, LV_STATE_CHECKED) && strstr(lv_label_get_text(ui.setFilesInfo), "Off"),
                    "files over Wi-Fi: off again");
            { // the radio's key on the card: saving, and a restore that asks first
                std::string used;
                ui.cbs.keyBackup = []() { return std::string("!a1b2c3d4.yml"); };
                ui.cbs.keyFiles = []() { return std::vector<std::string>{"!a1b2c3d4.yml"}; };
                ui.cbs.keyRestore = [&](const std::string &f) { used = f; return true; };
                auto pick = [&](const char *what) {
                    for (size_t i = 0; i < ui.sheetItems.size(); i++)
                        if (ui.sheetItems[i].text.find(what) != std::string::npos) {
                            auto fn = ui.sheetItems[i].fn;
                            ui.closeSheet();
                            if (fn)
                                fn();
                            pump(50);
                            return;
                        }
                };
                ui.openKeys();
                pump(50);
                shot("09k_settings_key");
                pick("Save my key");
                ui.openKeys();
                pick("Use ");
                rexpect(used.empty() && ui.sheetOv, "key restore: asks first");
                pick("Use it");
                rexpect(used == "!a1b2c3d4.yml", "key restore: the file picked");
                ui.cbs.keyBackup = nullptr, ui.cbs.keyFiles = nullptr, ui.cbs.keyRestore = nullptr;
            }
            { // the battery's calibration: a full cell reads full, pressing again changes nothing, a cell that isn't full is refused
                using hoptics::batteryMultiplier;
                const float m = batteryMultiplier(2, 2, 3.85f);
                rexpect(fabsf(3.85f * m / 2 - hoptics::kFullVolts) < .001f && fabsf(batteryMultiplier(2, m, hoptics::kFullVolts) - m) < .001f, "battery: reads full");
                rexpect(!batteryMultiplier(2, 2, 3.5f) && !batteryMultiplier(2, 2, 5) && !batteryMultiplier(2, 2, 0) && !batteryMultiplier(0, 0, 4), "battery: refused");
                rexpect(!batteryMultiplier(2.11f, 2.11f, 4.7f), "battery: the T-Deck's USB supply isn't a full cell");
                {
                    const uint8_t b = ui.myBattery, c = ui.myCharge;
                    const float v = ui.myVoltage;
                    auto bar = [&](uint16_t mv, uint8_t pct, bool usb) { ui.setBattery(mv, pct, usb); ui.refreshStatusBar(); return std::string(lv_label_get_text(ui.statusBatt)); };
                    rexpect(bar(4180, 99, true) == LV_SYMBOL_CHARGE " 99%", "battery: the level shows while charging");
                    rexpect(bar(4150, 97, false) == LV_SYMBOL_BATTERY_FULL " 97%", "battery: and once unplugged");
                    rexpect(bar(4780, 100, true).find('%') == std::string::npos, "battery: no level from a USB supply");
                    ui.myBattery = 255;
                    ui.refreshStatusBar();
                    rexpect(!*lv_label_get_text(ui.statusBatt), "battery: not measured yet, nothing shown");
                    ui.myBattery = b, ui.myCharge = c, ui.myVoltage = v;
                    ui.refreshStatusBar();
                }
                const float was = ui.myVoltage;
                float used = 2;
                ui.cbs.batteryCalibrated = [&]() { return (int)lroundf((used / 2 - 1) * 1000); };
                ui.cbs.calibrateBattery = [&](float v) { const float n = v > 0 ? batteryMultiplier(2, used, v) : 2; if (n) used = n; return n != 0; };
                ui.openSettings();
                pump(20);
                rexpect(!lv_obj_has_flag(ui.battCal, LV_OBJ_FLAG_HIDDEN) && lv_obj_has_flag(ui.battUndo, LV_OBJ_FLAG_HIDDEN), "battery: offered, nothing to undo");
                ui.myVoltage = 3.85f;
                lv_obj_t *full = lv_obj_get_child(ui.battCal, 1);
                lv_obj_send_event(full, LV_EVENT_CLICKED, nullptr);
                const float once = used;
                lv_obj_send_event(full, LV_EVENT_CLICKED, nullptr);
                rexpect(once > 2.1f && fabsf(used - once) < .001f && !lv_obj_has_flag(ui.battUndo, LV_OBJ_FLAG_HIDDEN), "battery: calibrated once");
                setView(ui, ui.battCal, LV_ANIM_OFF);
                pump(50);
                shot("09m_settings_battery");
                lv_obj_send_event(ui.battUndo, LV_EVENT_CLICKED, nullptr);
                rexpect(used == 2 && fabsf(ui.myVoltage - 3.85f) < .01f && lv_obj_has_flag(ui.battUndo, LV_OBJ_FLAG_HIDDEN), "battery: undone");
                ui.cbs.batteryCalibrated = nullptr, ui.cbs.calibrateBattery = nullptr;
                ui.myVoltage = was;
            }
            { // direct messages: our own switch, and a node that takes none
                int takes = -1;
                ui.cbs.setTakesDm = [&](bool on) { takes = on; };
                ui.openSettings();
                pump(20);
                rexpect(lv_obj_has_state(ui.setDmSw, LV_STATE_CHECKED), "direct messages: on by default");
                lv_obj_remove_state(ui.setDmSw, LV_STATE_CHECKED);
                lv_obj_send_event(ui.setDmSw, LV_EVENT_VALUE_CHANGED, nullptr);
                ui.openSettings();
                pump(20);
                rexpect(takes == 0 && !lv_obj_has_state(ui.setDmSw, LV_STATE_CHECKED), "direct messages: off is sent and stays off");
                setView(ui, ui.setDmSw, LV_ANIM_OFF);
                pump(50);
                shot("09l_settings_direct_messages");
                ui.setNodeNoDm(me, false);
                ui.cbs.setTakesDm = nullptr;
                ui.setNodeNoDm(0x11aa2204, true);
                rexpect(!ui.dmNode(0x11aa2204) && ui.chatKey == UINT32_MAX, "a node that takes no messages: no chat opens");
                ui.setNodeNoDm(0x11aa2204, false);
            }
            ui.cbs.sdInfo = nullptr;
            ui.openSettings();
            pump(20);
            rexpect(lv_obj_has_flag(ui.setSdCard, LV_OBJ_FLAG_HIDDEN), "storage: hidden without a card slot");
            ui.cbs.setFiles = nullptr;
            ui.setNetwork(false, false, 0, false, 0);
        }
        { // Country picker: a legal region for the country, on the band these boards have
            auto pickIn = [&](lv_obj_t *dd, const char *name) {
                for (uint32_t i = 0; i < lv_dropdown_get_option_count(dd); i++) {
                    lv_dropdown_set_selected(dd, i);
                    char b[64];
                    lv_dropdown_get_selected_str(dd, b, sizeof(b));
                    if (!strcmp(b, name))
                        break;
                }
                lv_obj_send_event(dd, LV_EVENT_VALUE_CHANGED, nullptr);
                pump(20);
            };
            ui.setRadio(1, "US", 4, "MediumFast", true, 3, 27, 913.125f);
            sentRegion = sentPreset = -1;
            pickIn(ui.setCountryDd, "Germany");
            rexpect(sentRegion == 3 && sentPreset == 4 && sentSlot == 0 && toastHas("Germany: EU_868 (EU_433 on 433 radios)"),
                    "country Germany: EU_868, keeps Medium Fast, mentions EU_433");
            ui.setRadio(3, "EU_868", 4, "MediumFast", true, 3, 27, 869.525f);
            pump(20);
            rexpect(lv_dropdown_get_selected(ui.setCountryDd) != 0, "country stays shown while its region is set");
            setView(ui, ui.setCountryDd, LV_ANIM_OFF);
            pump(300);
            shot("09g_settings_country");
            pickIn(ui.setCountryDd, "Malaysia");
            rexpect(sentRegion == 17, "country Malaysia: MY_919, not the 433 band");
            pickIn(ui.setCountryDd, "China");
            rexpect(sentRegion == 4 && toastHas("470 MHz"), "country China: CN, warns about the 470 MHz radio");
            ui.setRadio(1, "US", 0, "LongFast", true, 3, 27, 906.875f);
            pump(20);
            rexpect(lv_dropdown_get_selected(ui.setCountryDd) == 0, "country cleared when the region is not its own");
            sentRegion = -1;
            pickIn(ui.setCountryDd, "United States");
            rexpect(sentRegion == -1 && toastHas("United States: US"), "country already on its region: nothing sent");
            // Local mesh: region, preset and slot in one go
            pickIn(ui.setMeshDd, "USA - Tri-Cities WA");
            rexpect(sentRegion == 1 && sentPreset == 4 && sentSlot == 45 && toastHas("Set: US, Medium Fast, slot 45"), "local mesh: Sagebrush, Medium Fast, slot 45");
            pickIn(ui.setMeshDd, "NZ - Wellington");
            rexpect(sentRegion == 6 && sentPreset == 6 && sentSlot == 16, "local mesh: Wellington, ANZ Short Fast, slot 16");
            setView(ui, ui.setMeshDd, LV_ANIM_OFF);
            pump(300);
            shot("09h_settings_local_mesh");
            ui.setRadio(6, "ANZ", 6, "ShortFast", true, 3, 30, 918.875f);
            pump(20);
            rexpect(lv_dropdown_get_selected(ui.setMeshDd) == 0, "local mesh dropdown back to its prompt");
            pickIn(ui.setRegionDd, "EU_433 - Europe 433");
            rexpect(sentRegion == 2 && toastHas("433/470"), "433 region by hand: warns about the radio");
            lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        }
        int sentTx = -1, sentSig = -1;
        ui.cbs.setTransmit = [&](bool on) { sentTx = on; };
        ui.cbs.setSigPolicy = [&](int p) { sentSig = p; };
        ui.setTransmit(true);
        ui.setSigPolicy(0);
        ui.openSettings();
        pump(20);
        rexpect(lv_obj_has_state(ui.setTxSw, LV_STATE_CHECKED) && !lv_obj_has_flag(ui.setSigRow, LV_OBJ_FLAG_HIDDEN),
                "transmit on, signed-packets row shown");
        lv_obj_remove_state(ui.setTxSw, LV_STATE_CHECKED);
        lv_obj_send_event(ui.setTxSw, LV_EVENT_VALUE_CHANGED, nullptr);
        pump(20);
        rexpect(sentTx == 0 && !ui.txEnabled && toastHas("Receive only"), "receive-only mode");
        lv_dropdown_set_selected(ui.setSigDd, 2);
        lv_obj_send_event(ui.setSigDd, LV_EVENT_VALUE_CHANGED, nullptr);
        pump(20);
        rexpect(sentSig == 2 && toastHas("Strict"), "signed packets: strict");
        setView(ui, ui.setSigDd, LV_ANIM_OFF);
        pump(300);
        shot("09f_settings_transmit_signing");
        ui.closeSettings();
        ui.selectTab(HopticsUI::T_HOME);
        pump(50);
        rexpect(strstr(lv_label_get_text(ui.homeRadio), "Transmit off") != nullptr, "Home says Transmit off");
        ui.setTransmit(true);
        ui.setSigPolicy(0);
        ui.cbs.setTransmit = nullptr;
        ui.cbs.setSigPolicy = nullptr;
        ui.cbs.setRegion = nullptr;
        ui.cbs.setPreset = nullptr;
        ui.cbs.setLicensed = nullptr;
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        ui.setRadio(1, "US", 0, "LongFast", true, 3, 27, 906.875f);
        printf("radio settings: %d failed checks\n", rfails);
        { // low battery, as on Hoptics-MC: one warning after two low readings from a cell; never on USB
            int bf = 0;
            auto shown = [&]() { return !lv_obj_has_flag(ui.toast, LV_OBJ_FLAG_HIDDEN) && strstr(lv_label_get_text(ui.toastLabel), "Battery low"); };
            lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
            ui.updateMetrics(me, 101, 3.3f, -1, -1); ui.updateMetrics(me, 101, 3.3f, -1, -1); // USB: nothing
            bf += shown(); 
            ui.updateMetrics(me, 9, 3.55f, -1, -1); bf += shown();          // one low reading: not yet
            ui.updateMetrics(me, 8, 3.54f, -1, -1); bf += !shown();         // two: warned
            pump(50); shot("97_low_battery");
            lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
            ui.updateMetrics(me, 7, 3.53f, -1, -1); ui.updateMetrics(me, 7, 3.52f, -1, -1); bf += shown(); // once only
            ui.updateMetrics(me, 101, 4.1f, -1, -1);                        // charged
            ui.updateMetrics(me, 9, 3.55f, -1, -1); ui.updateMetrics(me, 9, 3.55f, -1, -1); bf += !shown(); // warns again
            lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
            ui.updateMetrics(me, 87, 4.02f, 18.4f, 2.6f);
            printf("low battery: %d failed checks\n", bf);
            if (bf)
                return 1;
        }
        if (rfails)
            return 1;
    }
    { // screen asleep: packets and the 1 s tick send nothing to the panel; waking redraws with the news
        int sf = 0;
        ui.selectTab(HopticsUI::T_HOME);
        pump(50);
        const uint32_t before = ui.pktTotal;
        ui.setAsleep(true);
        const int f0 = flushes;
        for (int i = 0; i < 5; i++) {
            ui.onPacket(0x1234abcd, 0xffffffff, 1, 1, -90, 5.5f, ui.nowTs, false);
            ui.tick(ui.nowTs + 1);
            pump(200);
        }
        sf += flushes != f0; // nothing drawn while dark
        ui.setAsleep(false);
        pump(50);
        sf += flushes == f0; // drawn again on wake
        char want[16];
        snprintf(want, sizeof(want), "%u total", (unsigned)(before + 5));
        sf += strcmp(lv_label_get_text(ui.homeRateSub), want) != 0; // and up to date
        printf("screen asleep: %d failed checks\n", sf);
        if (sf)
            return 1;
    }
    if (hoptics::board::kRedrawPages) { // part of a new page lost on the way to the panel: the second draw puts it right
        int rf = 0;
        static uint16_t want[320 * 320];
        const size_t bytes = WD * HT * sizeof(uint16_t);
        ui.openSettings();
        pump(600);
        memcpy(want, fb, bytes);
        ui.closeSettings();
        pump(600);
        cutStrip = true;
        ui.openSettings();
        pump(100);
        cutStrip = false;
        rf += memcmp(want, fb, bytes) == 0; // the home page shows through
        pump(400);
        rf += memcmp(want, fb, bytes) != 0; // gone
        const int f0 = flushes;
        pump(3000);
        rf += flushes != f0; // and then the page is left alone
        ui.closeSettings();
        pump(600);
        printf("page drawn twice: %d failed checks\n", rf);
        if (rf)
            return 1;
    }
    setView(ui, ui.setPsk, LV_ANIM_OFF); lv_obj_scroll_by(lv_obj_get_parent(lv_obj_get_parent(lv_obj_get_parent(ui.setPsk))), 0, -90, LV_ANIM_OFF);
    pump(20);
    shot("44_settings_wifi");
    // web page card: the sign-in PIN, and channel chat on (the snapshot then carries channel messages and channels)
    ui.setWebPin(482913);
    ui.setWebChat(true);
    setView(ui, ui.setWebPinLbl, LV_ANIM_OFF);
    pump(20);
    shot("44b_settings_web_page");
    {
        std::string js;
        ui.buildSnapshotJson(js);
        FILE *jf = fopen((outDir + "/snapshot_chat.json").c_str(), "w");
        if (jf) {
            fwrite(js.data(), 1, js.size(), jf);
            fclose(jf);
        }
    }
    ui.setWebChat(false);
    // MQTT + reach check: connected to a regional server, uploads allowed, but not listening on the channel yet
    ui.setMqttConfig(true, "mqtt.bayme.sh", "meshdev", true, "msh/US/bayarea");
    ui.setOkToMqtt(true);
    ui.setDownlink(false);
    ui.openSettings();
    pump(20);
    setView(ui, ui.setMqttCheck[0], LV_ANIM_OFF);
    lv_obj_scroll_by(lv_obj_get_parent(lv_obj_get_parent(ui.setMqttCheck[0])), 0, -86, LV_ANIM_OFF);
    pump(20);
    shot("56_settings_mqtt");
    setView(ui, ui.setMqttRoot, LV_ANIM_OFF);
    pump(20);
    shot("56b_settings_mqtt_fields");
    setView(ui, ui.setDownSw, LV_ANIM_OFF);
    lv_obj_scroll_by(lv_obj_get_parent(lv_obj_get_parent(lv_obj_get_parent(ui.setDownSw))), 0, -230, LV_ANIM_OFF);
    pump(20);
    shot("56c_settings_mqtt_setup");
    { // All Meshtastic settings: a generated schema, values in, only the changed ones out
        std::vector<std::string> secs = {"Device", "LoRa"};
        std::vector<HopticsUI::AllSetting> fl = {
            {0, "Role", HopticsUI::AK_ENUM, "Client\nClient mute\nRouter", 0},
            {0, "Time zone (POSIX)", HopticsUI::AK_STR, "", 64},
            {1, "Hop limit", HopticsUI::AK_NUM, "", 0},
            {1, "TX enabled", HopticsUI::AK_BOOL, "", 0},
            {1, "Frequency offset", HopticsUI::AK_FLOAT, "", 0},
            {1, "Wi-Fi password", HopticsUI::AK_SECRET, "", 64},
            {1, "IPv4 config IP", HopticsUI::AK_IP, "", 0},
        };
        std::vector<std::string> vals = {"2", "PST8PDT", "3", "1", "0", "", "192.168.1.20"};
        int reqs = 0, savedSec = -1;
        std::vector<std::pair<int, std::string>> got;
        ui.setAllSchema(secs, fl);
        ui.cbs.allGet = [&](int i) { return vals[i]; };
        ui.cbs.allLoaded = [&](int) { return true; };
        ui.cbs.allRequest = [&](int) { reqs++; };
        ui.cbs.allSave = [&](int s, const std::vector<std::pair<int, std::string>> &c) {
            savedSec = s;
            got = c;
            return 0;
        };
        ui.openSettings();
        pump(20);
        ui.openAllSettings();
        pump(50);
        bool ok = ui.allCur == 0 && ui.allRowW.size() == 2 && reqs == 1;
        shot("57_all_settings_device");
        lv_dropdown_set_selected(ui.allSecDd, 1);
        lv_obj_send_event(ui.allSecDd, LV_EVENT_VALUE_CHANGED, nullptr);
        pump(50);
        ok = ok && ui.allCur == 1 && ui.allRowW.size() == 5 && reqs == 2 &&
             !strcmp(lv_textarea_get_text(ui.allRowW[4]), "192.168.1.20");
        shot("57b_all_settings_lora");
        lv_textarea_set_text(ui.allRowW[0], "5");   // hop limit
        lv_obj_remove_state(ui.allRowW[1], LV_STATE_CHECKED); // TX off
        lv_obj_send_event(ui.allSaveBtn, LV_EVENT_CLICKED, nullptr);
        pump(20);
        ok = ok && savedSec == 1 && got.size() == 2 && got[0].first == 2 && got[0].second == "5" && got[1].first == 3 &&
             got[1].second == "0";
        vals[2] = "5";
        vals[3] = "0";
        ui.allSectionArrived(1); // the radio's answer after the save: nothing new, no redraw
        ok = ok && ui.allRowW.size() == 5;
        printf("%s all settings: sections, values in, only the changes out\n", ok ? "ok  " : "FAIL");
        ui.closeAllSettings();
        ui.closeSettings();
        if (!ok)
            return 1;
    }
    { // MQTT: BayMesh-style gateway (uplink on, downlink off) and the other module settings reach the callback
        int up = -1, down = -1, fl = -1;
        ui.cbs.setMqtt = [&](bool, const char *, const char *, const char *, const char *, bool, bool d, bool u, uint8_t f) {
            down = d;
            up = u;
            fl = f;
        };
        ui.setMqttConfig(true, "mqtt.bayme.sh", "meshdev", true, "msh/US/bayarea", HopticsUI::MQTT_ENC);
        ui.setDownlink(false);
        ui.setUplink(false);
        ui.openSettings();
        pump(20);
        bool ok = lv_obj_has_state(ui.setMqttFlag[0], LV_STATE_CHECKED) && !lv_obj_has_state(ui.setMqttFlag[3], LV_STATE_CHECKED);
        lv_obj_add_state(ui.setUpSw, LV_STATE_CHECKED);
        lv_obj_add_state(ui.setMqttFlag[3], LV_STATE_CHECKED); // map report
        ui.cbs.setMqtt(true, "mqtt.bayme.sh", "meshdev", nullptr, "msh/US/bayarea", true,
                       lv_obj_has_state(ui.setDownSw, LV_STATE_CHECKED), lv_obj_has_state(ui.setUpSw, LV_STATE_CHECKED),
                       ui.mqttFlagsFromSwitches());
        ok = ok && up == 1 && down == 0 && fl == (HopticsUI::MQTT_ENC | HopticsUI::MQTT_MAP);
        printf("%s mqtt: gateway uplink, no downlink, encryption + map report\n", ok ? "ok  " : "FAIL");
        setView(ui, ui.setMqttFlag[4], LV_ANIM_OFF);
        pump(20);
        shot("56d_settings_mqtt_more");
        ui.cbs.setMqtt = nullptr;
        ui.setUplink(false);
        if (!ok)
            return 1;
    }
    ui.setDownlink(true);
    ui.closeSettings();
    ui.openChat(1);
    pump(50);
    shot("57_chat_reach");
    ui.openReach(11);
    pump(50);
    shot("58_reach");
    lv_obj_scroll_by(lv_obj_get_child(ui.reachOv, 1), 0, -200, LV_ANIM_OFF);
    pump(20);
    shot("58b_reach_gateways");
    ui.closeReach();
    ui.closeChat();
    ui.openChat(0x11aa2204);
    ui.openReach(12);
    pump(50);
    shot("58c_reach_none");
    ui.closeReach();
    ui.closeChat();
    {
        std::string js;
        ui.buildSnapshotJson(js);
        FILE *jf = fopen("shots/snapshot_reach.json", "w");
        fwrite(js.data(), 1, js.size(), jf);
        fclose(jf);
    }
    setView(ui, ui.setMapSw, LV_ANIM_OFF);
    pump(20);
    shot("45_settings_map");
    ui.setRingtone(3);
    ui.openSettings();
    pump(20);
    setView(ui, ui.setToneDd, LV_ANIM_OFF);
    pump(20);
    shot("46_settings_sound");
    lv_dropdown_open(ui.setToneDd);
    pump(20);
    shot("46b_sound_list");
    lv_dropdown_close(ui.setToneDd);
    ui.closeSettings();
    // problem reports: plain report from Settings, then a fresh crash and a restart loop
    ui.setDeviceInfo("2.8.3.e42ae67", 0, true, true);
    ui.openSettings();
    pump(20);
    setView(ui, ui.setInfo, LV_ANIM_OFF);
    lv_obj_scroll_by(lv_obj_get_child(ui.setOv, 1), 0, -40, LV_ANIM_OFF);
    pump(20);
    shot("50_settings_device");
    setView(ui, ui.setShutdownBtn, LV_ANIM_OFF);
    lv_obj_scroll_by(lv_obj_get_child(ui.setOv, 1), 0, -70, LV_ANIM_OFF);
    pump(20);
    shot("50c_settings_report_button");
    ui.showSettingsPage(HopticsUI::SI_DEVICE);
    lv_obj_scroll_to_y(lv_obj_get_child(ui.setOv, 1), 100000, LV_ANIM_OFF);
    pump(20);
    shot("55_settings_support");
    ui.openReport(false);
    pump(20);
    shot("47_report_problem");
    ui.closeReport();
    ui.closeSettings();
    {
        hoptics::CrashRecord r;
        r.kind = hoptics::CK_CRASH;
        r.count = 2;
        r.streak = 1;
        r.build = 13;
        snprintf(r.ver, sizeof(r.ver), "0.2.1");
        snprintf(r.reason, sizeof(r.reason), "abort()");
        snprintf(r.task, sizeof(r.task), "loopTask");
        r.pc = 0x421e9caf;
        const uint32_t bt[8] = {0x421e9ce4, 0x421e9dbf, 0x421e9e52, 0x42013111, 0x42013146, 0x420134a3, 0x42076661, 0x420ad25e};
        for (int i = 0; i < 8; i++)
            r.bt[i] = bt[i];
        r.btDepth = 8;
        r.upSecs = 12;
        r.heapKB = 84;
        r.psramKB = 92;
        hoptics::Report::get().inject(r, true);
        ui.crashShown = false;
        ui.showCrashReportIfAny();
        pump(20);
        shot("48_report_crash");
        lv_obj_scroll_to_y(lv_obj_get_child(ui.repOv, 1), 400, LV_ANIM_OFF);
        pump(20);
        shot("48b_report_crash_details");
        ui.closeReport();
        r.streak = 4;
        r.count = 5;
        hoptics::Report::get().inject(r, true);
        ui.openReport(true);
        pump(20);
        shot("49_report_loop");
        ui.closeReport();
        ui.openSettings();
        pump(20);
        setView(ui, ui.setInfo, LV_ANIM_OFF);
        lv_obj_scroll_by(lv_obj_get_child(ui.setOv, 1), 0, -40, LV_ANIM_OFF);
        pump(20);
        shot("50b_settings_device_crash");
        ui.closeSettings();
        std::string d = hoptics::Report::get().details("2.8.3.e42ae67", ui.reportStatus());
        std::string u = hoptics::Report::get().issueUrl(true, d);
        FILE *uf = fopen((outDir + "/report_url.txt").c_str(), "w");
        fprintf(uf, "%s\n", u.c_str());
        fclose(uf);
        printf("report url %zu chars\n", u.size());
    }
    {
        // an R8-style freeze: no core dump, but the IRAM panic hook and the trail filled in
        hoptics::CrashRecord r;
        r.kind = hoptics::CK_WATCHDOG;
        r.count = 7;
        r.streak = 1;
        r.build = 420;
        snprintf(r.ver, sizeof(r.ver), "0.3.20");
        snprintf(r.reason, sizeof(r.reason), "interrupt watchdog");
        r.upSecs = 72120;
        r.heapKB = 59;
        r.psramKB = 1968;
        r.fzMask = 3;
        r.fzPc[0] = 0x40386f2a;
        r.fzRa[0] = 0x4200a1b4;
        r.fzCause[0] = 5;
        r.fzPc[1] = 0x420c11e8;
        r.fzRa[1] = 0x420c1302;
        r.fzCause[1] = 6;
        r.flags = hoptics::CF_TRAIL | hoptics::CF_FLASH_ERASE | hoptics::CF_LORA_TX;
        r.flashAddr = 0xc9f000;
        r.battMv = 3712;
        r.battMinMv = 3405;
        hoptics::Report::get().inject(r, true);
        ui.openReport(true);
        pump(20);
        shot("49c_report_freeze_trail");
        ui.closeReport();
        std::string d = hoptics::Report::get().details("2.8.3.65961e2", ui.reportStatus());
        std::string u = hoptics::Report::get().issueUrl(true, d);
        FILE *uf = fopen((outDir + "/report_url_freeze.txt").c_str(), "w");
        fprintf(uf, "%s\n%s\n", d.c_str(), u.c_str());
        fclose(uf);
        printf("freeze report url %zu chars\n", u.size());
    }
    ui.openSettings();
    pump(20);
    setView(ui, ui.setBt, LV_ANIM_OFF);
    pump(20);
    shot("40_settings_phone_mode");
    ui.showPhoneMode(482913, false);
    pump(30);
    shot("41_phone_mode");
    ui.showPhoneMode(0, true);
    pump(30);
    shot("42_phone_mode_leaving");
    { lv_mem_monitor_t mon; lv_mem_monitor(&mon); printf("LVGL mem after theme switches: %u KB used (max %u KB, frag %u%%)\n", (unsigned)((mon.total_size-mon.free_size)/1024), (unsigned)(mon.max_used/1024), (unsigned)mon.frag_pct); }

    // ------------------------------------------------------------ keyboard and trackball navigation
    // Landscape panels are the keyboard devices, so their run adds these (HARNESS_KEYS=1/0 overrides).
    const char *kv = getenv("HARNESS_KEYS");
    if (kv ? atoi(kv) != 0 : WD > HT) {
        lv_obj_t *phone = ui.phoneScreen;
        ui.phoneScreen = nullptr;
        lv_screen_load(ui.mainScreen);
        lv_obj_delete(phone);
        ui.closeSettings(); // still open under the phone-mode shots
        lv_indev_t *kbd = lv_indev_create();
        lv_indev_set_type(kbd, LV_INDEV_TYPE_KEYPAD);
        lv_indev_set_read_cb(kbd, kbd_read);
        lv_indev_t *enc = lv_indev_create();
        lv_indev_set_type(enc, LV_INDEV_TYPE_ENCODER);
        lv_indev_set_read_cb(enc, enc_read);
        ui.inputDevicesChanged(); // like a board whose keyboard came up after the screen
        int fails = 0;
        auto focused = [&]() { return lv_group_get_focused(lv_group_get_default()); };
        auto expect = [&](bool ok, const char *what) {
            if (!ok) {
                lv_obj_t *f = focused();
                printf("KEYS FAIL: %s (focus %p, parent %p, index %d, tab %d)\n", what, (void *)f,
                       f ? (void *)lv_obj_get_parent(f) : nullptr, f ? (int)lv_obj_get_index(f) : -1, (int)ui.activeTab);
                fails++;
            }
        };
        expect(lv_group_get_default() && lv_indev_get_group(kbd) == lv_group_get_default(), "keyboard on the default group");

        ui.selectTab(HopticsUI::T_HOME);
        pump(100);
        expect(focused() == ui.homeEnv, "Home starts on the environment card");
        kshot("60_keys_home");
        key(LV_KEY_DOWN);
        expect(focused() == ui.homeLoc, "DOWN: your location (opens the Location card)");
        kshot("60a_keys_home_location");
        key(LV_KEY_DOWN);
        expect(focused() == ui.homeLast[0], "DOWN: first last-heard row");
        kshot("60b_keys_home_last_heard");

        key(LV_KEY_RIGHT); // next tab (Hoptics-MC's order: Home, Map, Live, Nodes, Chats, Stats)
        expect(ui.activeTab == HopticsUI::T_MAP, "RIGHT: Map tab");
        key(LV_KEY_RIGHT);
        expect(ui.activeTab == HopticsUI::T_LIVE, "RIGHT again: Live tab");
        key(LV_KEY_DOWN, 4); // past the three filter chips to the second row
        expect(focused() == ui.liveRows[1].row, "DOWN x4: second live row");
        kshot("61_keys_live_row");
        uint32_t rowNode = (uint32_t)(uintptr_t)lv_obj_get_user_data(ui.liveRows[1].row);
        key(LV_KEY_ENTER);
        expect(!lv_obj_has_flag(ui.nodeOv, LV_OBJ_FLAG_HIDDEN) && ui.nodeOvNum == rowNode, "ENTER: that node's page");
        kshot("62_keys_node");
        key(LV_KEY_DOWN);
        kshot("62b_keys_node_actions");
        key(LV_KEY_ESC);
        expect(lv_obj_has_flag(ui.nodeOv, LV_OBJ_FLAG_HIDDEN) && focused() == ui.liveRows[1].row, "ESC: back on the same row");
        kshot("63_keys_back_to_list");

        key('c'); // shortcut
        expect(ui.activeTab == HopticsUI::T_CHAT, "'c': Chat tab");
        key(LV_KEY_DOWN);
        key(LV_KEY_ENTER);
        expect(!lv_obj_has_flag(ui.chatOv, LV_OBJ_FLAG_HIDDEN) && focused() == ui.chatInput, "ENTER on a chat: typing in the message");
        type("On my way, ETA 20 min");
        kshot("64_keys_chat_typing");
        key(LV_KEY_ENTER); // send
        expect(lv_textarea_get_text(ui.chatInput)[0] == 0, "ENTER: sent");
        key(LV_KEY_UP); // to the conversation, then scroll it
        expect(focused() == ui.chatMsgs, "UP: the conversation");
        key(LV_KEY_UP, 2);
        kshot("64b_keys_chat_scrolled");
        key(LV_KEY_ESC);
        expect(lv_obj_has_flag(ui.chatOv, LV_OBJ_FLAG_HIDDEN) && ui.activeTab == HopticsUI::T_CHAT, "ESC: back to the chat list");
        kshot("64c_keys_chat_list");

        for (int i = 0; i < 30 && focused() != ui.statusGear; i++)
            key(LV_KEY_NEXT);
        expect(focused() == ui.statusGear, "NEXT: reaches the settings gear");
        kshot("65_keys_gear");
        key(LV_KEY_ENTER);
        expect(focused() == ui.setIdx[HopticsUI::SI_RADIO], "Settings start on the category list (Radio)");
        kshot("65a_keys_settings_list");
        key(LV_KEY_DOWN, 4);
        expect(focused() == ui.setIdx[HopticsUI::SI_DISPLAY], "DOWN x4: Display");
        key(LV_KEY_ENTER);
        expect(focused() == ui.setThemeDd, "ENTER on Display: its first setting, the theme");
        kshot("65b_keys_settings");
        key(LV_KEY_ENTER);
        expect(lv_dropdown_is_open(ui.setThemeDd), "ENTER: list open");
        key(LV_KEY_DOWN);
        kshot("65c_keys_settings_list");
        key(LV_KEY_ESC);
        expect(!lv_dropdown_is_open(ui.setThemeDd) && !lv_obj_has_flag(ui.setOv, LV_OBJ_FLAG_HIDDEN), "ESC: list closed, still in Settings");
        key(LV_KEY_DOWN);
        expect(focused() == ui.setBright, "DOWN: brightness");
        int32_t b0 = lv_slider_get_value(ui.setBright);
        key(LV_KEY_LEFT, 3);
        expect(lv_slider_get_value(ui.setBright) < b0 && ui.brightness == lv_slider_get_value(ui.setBright), "LEFT: dimmer, applied");
        kshot("66_keys_settings_slider");
        key(LV_KEY_ESC);
        expect(!lv_obj_has_flag(ui.setOv, LV_OBJ_FLAG_HIDDEN) && focused() == ui.setIdx[HopticsUI::SI_DISPLAY],
               "ESC on a category page: back to the list, on Display");
        key(LV_KEY_DOWN, 3);
        expect(focused() == ui.setIdx[HopticsUI::SI_DEVICE], "DOWN x3: System");
        key(LV_KEY_ENTER);
        expect(lv_obj_has_flag(ui.setPage[HopticsUI::SI_DISPLAY], LV_OBJ_FLAG_HIDDEN) &&
                   !lv_obj_has_flag(ui.setPage[HopticsUI::SI_DEVICE], LV_OBJ_FLAG_HIDDEN),
               "ENTER on System: only its page shows");
        for (int i = 0; i < 40 && focused() != ui.setShort; i++)
            key(LV_KEY_DOWN);
        expect(focused() == ui.setShort, "DOWN: short name field");
        key(LV_KEY_BACKSPACE);
        type("Hx");
        key(LV_KEY_ENTER);
        expect(focused() == ui.setLong, "ENTER in a field: next field");
        kshot("66b_keys_settings_names");
        key(LV_KEY_ESC);
        expect(focused() == ui.setIdx[HopticsUI::SI_DEVICE], "ESC: back to the list, on System");
        key(LV_KEY_ESC);
        expect(lv_obj_has_flag(ui.setOv, LV_OBJ_FLAG_HIDDEN) && focused() == ui.statusGear, "ESC: Settings closed, back on the gear");

        key('m');
        expect(ui.activeTab == HopticsUI::T_MAP, "'m': Map tab");
        key(LV_KEY_DOWN, 3);
        expect(focused() == ui.mapArea, "DOWN x3: the map");
        key(LV_KEY_ENTER);
        expect(ui.mapPan, "ENTER: panning");
        key(LV_KEY_RIGHT);
        key(LV_KEY_UP);
        kshot("67_keys_map_pan");
        key(LV_KEY_ENTER);
        expect(!ui.mapPan && focused() == ui.mapArea, "ENTER: done panning");

        key('s');
        key(LV_KEY_DOWN, 2);
        kshot("68_keys_stats_scroll");

        // trackball: turns move, left / right switch tabs, press opens
        key('n');
        turn(6); // past the four sorts, the search box and the filter
        expect(focused() == ui.nodeRows[0].row, "trackball down x6: first node row");
        kshot("69_keys_trackball_nodes");
        ball(LV_KEY_DOWN); // trackball left
        expect(ui.activeTab == HopticsUI::T_LIVE, "trackball left: previous tab");
        ball(LV_KEY_UP); // trackball right
        expect(ui.activeTab == HopticsUI::T_NODES, "trackball right: next tab");
        turn(6);
        ball(LV_KEY_ENTER);
        expect(!lv_obj_has_flag(ui.nodeOv, LV_OBJ_FLAG_HIDDEN), "trackball press: node page");
        ball(LV_KEY_DOWN);
        expect(lv_obj_has_flag(ui.nodeOv, LV_OBJ_FLAG_HIDDEN), "trackball left in a page: back");
        ui.openChat(1);
        pump(50);
        turn(-1); // from the message field up to the conversation
        expect(focused() == ui.chatMsgs, "trackball up: the conversation");
        ball(LV_KEY_ENTER); // edit mode: turning goes message by message
        turn(-2);
        expect(ui.chatSel == (int)ui.chatBubbles.size() - 2, "trackball: two messages up");
        kshot("69b_keys_trackball_scroll");
        ball(LV_KEY_ENTER);
        expect(ui.sheetOv != nullptr, "trackball press on a message: its actions");
        kshot("69c_keys_message_actions");
        ball(LV_KEY_DOWN); // left: back
        expect(!ui.sheetOv && !lv_obj_has_flag(ui.chatOv, LV_OBJ_FLAG_HIDDEN), "trackball left: actions closed, chat still open");
        ball(LV_KEY_DOWN);
        expect(lv_obj_has_flag(ui.chatOv, LV_OBJ_FLAG_HIDDEN), "trackball left: chat closed");

        // focus in every theme
        for (int t = 0; t < hoptics::TH_COUNT; t++) {
            ui.setTheme(t);
            key('n');
            lv_group_focus_obj(ui.sortBtns[3]); // the tab remembers its last row: start from the sort buttons
            key(LV_KEY_DOWN, 4);
            expect(focused() == ui.nodeRows[1].row, "theme: second node row");
            kshot((std::string("70_keys_nodes_") + themeFile(t)).c_str());
            ui.openSettings();
            pump(50);
            key(LV_KEY_DOWN, 3);
            kshot((std::string("70b_keys_settings_") + themeFile(t)).c_str());
            key(LV_KEY_ESC);
        }
        ui.setTheme(0);

        // first-boot wizard by keys
        ui.wizardShown = false;
        ui.region = 0;
        ui.maybeShowWizard();
        pump(50);
        expect(focused() == ui.wizRegion, "wizard starts on the region");
        kshot("71_keys_wizard_region");
        key(LV_KEY_RIGHT);
        expect(ui.wizStep == 1 && focused() == ui.wizLong, "RIGHT: names, on the long name");
        type(" 2");
        key(LV_KEY_ENTER);
        expect(focused() == ui.wizShort, "ENTER: on to the short name");
        kshot("71b_keys_wizard_name");
        key(LV_KEY_ENTER);
        expect(focused() == ui.wizNext, "ENTER: on to Next (before Skip)");
        key(LV_KEY_ENTER);
        expect(ui.wizStep == 2, "ENTER on Next: the look");
        key(LV_KEY_DOWN);
        kshot("71c_keys_wizard_theme");
        key(LV_KEY_ESC, 2);
        expect(ui.wizStep == 0 && !lv_obj_has_flag(ui.wizOv, LV_OBJ_FLAG_HIDDEN), "ESC: back two steps, still in the wizard");
        lv_obj_add_flag(ui.wizOv, LV_OBJ_FLAG_HIDDEN);
        ui.keyScope();

        ui.openReport(false);
        pump(20);
        kshot("72_keys_report");
        key(LV_KEY_ESC);
        expect(lv_obj_has_flag(ui.repOv, LV_OBJ_FLAG_HIDDEN), "ESC: report closed");

        ui.keyCommand(HopticsUI::KEY_COMPOSE); // ThinkNode M9 "preset" key
        expect(!lv_obj_has_flag(ui.chatOv, LV_OBJ_FLAG_HIDDEN) && focused() == ui.chatInput, "compose key: primary channel, typing");
        ui.keyCommand(HopticsUI::KEY_HOME);
        expect(lv_obj_has_flag(ui.chatOv, LV_OBJ_FLAG_HIDDEN) && ui.activeTab == HopticsUI::T_HOME, "home key");

        // ThinkNode M9 location key: short press = the Location card, long press = GPS on / off
        int sent = 0, gpsSet = -1;
        ui.cbs.sendPosition = [&](int32_t, int32_t, int32_t) { return ++sent > 0; };
        ui.cbs.setGps = [&](bool on) { gpsSet = on; };
        auto hidden = [](lv_obj_t *o) { return lv_obj_has_flag(o, LV_OBJ_FLAG_HIDDEN); };
        auto toastIs = [&](const char *t) { return !hidden(ui.toast) && strstr(lv_label_get_text(ui.toastLabel), t); };
        ui.setGpsMode(1);
        ui.updatePosition(me, 397950000, -895650000, 80, 9); // a fresh fix from 9 satellites
        ui.keyCommand(HopticsUI::KEY_LOCATION);
        expect(!hidden(ui.locOv) && focused() == ui.locMapBtn, "location key: the card, on Show on map");
        kshot("75_keys_location");
        key(LV_KEY_DOWN);
        key(LV_KEY_ENTER);
        expect(sent == 1 && toastIs("Position sent"), "Send my position");
        kshot("75b_keys_location_sent");
        key(LV_KEY_DOWN);
        key(LV_KEY_ENTER);
        expect(focused() == ui.locGpsBtn && gpsSet < 0, "GPS button: asks for a second press");
        kshot("75c_keys_location_gps_confirm");
        key(LV_KEY_ENTER);
        expect(gpsSet == 0 && ui.gpsMode == 0 && toastIs("Turning GPS off"), "second press: GPS off, the radio restarts");
        kshot("75d_keys_location_gps_off");
        ui.keyCommand(HopticsUI::KEY_LOCATION);
        expect(hidden(ui.locOv) && ui.activeTab == HopticsUI::T_HOME, "location key again: card closed");
        ui.keyCommand(HopticsUI::KEY_GPS);
        expect(gpsSet == 1 && ui.gpsMode == 1 && toastIs("Turning GPS on"), "long press: GPS on");
        kshot("75e_keys_gps_long_press");
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        ui.keyCommand(HopticsUI::KEY_COMPOSE); // over a chat: ESC goes back to it
        ui.keyCommand(HopticsUI::KEY_LOCATION);
        expect(!hidden(ui.locOv) && !hidden(ui.chatOv), "location key over a chat");
        key(LV_KEY_ESC);
        expect(hidden(ui.locOv) && !hidden(ui.chatOv) && focused() == ui.chatInput, "ESC: back in the chat, typing");
        ui.keyCommand(HopticsUI::KEY_LOCATION);
        ui.mapUserPan = true;
        key(LV_KEY_ENTER);
        expect(hidden(ui.locOv) && hidden(ui.chatOv) && ui.activeTab == HopticsUI::T_MAP && !ui.mapUserPan,
               "Show on map: the map, following us");
        kshot("75f_keys_location_map");
        ui.keyCommand(HopticsUI::KEY_HOME);
        {
            HopticsUI::Node *mn = ui.nodePtr(me); // no position yet: only the GPS button can do anything
            mn->hasPos = false;
            const uint32_t fixAt = ui.myFixTime;
            ui.myFixTime = 0;
            ui.keyCommand(HopticsUI::KEY_LOCATION);
            expect(focused() == ui.locGpsBtn && lv_obj_has_state(ui.locMapBtn, LV_STATE_DISABLED), "no position: on the GPS button");
            kshot("75g_keys_location_no_fix");
            key(LV_KEY_ESC);
            ui.dirtyHome = true;
            ui.tick(ui.nowTs);
            lv_obj_scroll_to_view_recursive(ui.homeLoc, LV_ANIM_OFF);
            kshot("75h_keys_home_no_fix");
            mn->hasPos = true; // only the stored position from the node list: shown, not sent
            ui.keyCommand(HopticsUI::KEY_LOCATION);
            expect(focused() == ui.locMapBtn && lv_obj_has_state(ui.locSendBtn, LV_STATE_DISABLED), "stored position: map, no send");
            kshot("75j_keys_location_last_known");
            key(LV_KEY_ESC);
            ui.myFixTime = fixAt;
            ui.gpsMode = -1; // a radio without a receiver
            ui.keyCommand(HopticsUI::KEY_GPS);
            expect(gpsSet == 1 && toastIs("No GPS on this radio"), "long press without GPS");
            kshot("75i_keys_gps_none");
            lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
            ui.gpsMode = 1;
        }
        for (int t = 0; t < hoptics::TH_COUNT; t++) {
            ui.setTheme(t);
            ui.keyCommand(HopticsUI::KEY_LOCATION);
            key(LV_KEY_DOWN);
            kshot((std::string("76_keys_location_") + themeFile(t)).c_str());
            key(LV_KEY_ESC);
        }
        ui.setTheme(0);
        ui.keyCommand(HopticsUI::KEY_HOME);

        { // ThinkNode M9 arrows: all four move the focus by screen position
            ui.arrowNav = true;
            ui.selectTab(HopticsUI::T_MAP);
            pump(50);
            lv_obj_t *bar = lv_obj_get_parent(ui.mapRange);
            lv_obj_t *fit = lv_obj_get_child(bar, 0), *minus = lv_obj_get_child(bar, 1), *plus = lv_obj_get_child(bar, 2);
            ui.keyScope(ui.mapArea);
            pump(20);
            expect(focused() == ui.mapArea, "arrows: on the map");
            key(LV_KEY_UP);
            expect(focused() == fit || focused() == minus || focused() == plus, "arrows: UP from the map reaches the zoom bar");
            ui.keyScope(fit);
            pump(20);
            key(LV_KEY_RIGHT);
            expect(focused() == minus, "arrows: RIGHT from Fit: minus");
            key(LV_KEY_RIGHT);
            expect(focused() == plus, "arrows: RIGHT again: plus");
            const int z = ui.mapZ;
            key(LV_KEY_ENTER);
            expect(ui.mapZ == z + 1, "arrows: ENTER on plus zooms in");
            key(LV_KEY_LEFT);
            key(LV_KEY_LEFT);
            expect(focused() == fit && ui.activeTab == HopticsUI::T_MAP, "arrows: LEFT back to Fit, still on the map");
            kshot("78_keys_m9_map_zoom_bar");
            key(LV_KEY_DOWN);
            expect(focused() == ui.mapArea, "arrows: DOWN onto the map");
            key(LV_KEY_DOWN);
            expect(lv_obj_get_parent(focused()) == ui.navBar, "arrows: DOWN again: the tab bar");
            lv_obj_t *t0 = focused();
            key(lv_obj_get_width(ui.navBar) > lv_obj_get_height(ui.navBar) ? LV_KEY_RIGHT : LV_KEY_DOWN); // along the bar
            expect(lv_obj_get_parent(focused()) == ui.navBar && focused() != t0, "arrows: along the tabs");
            kshot("78b_keys_m9_tabs");
            ui.arrowNav = false;
            ui.keyCommand(HopticsUI::KEY_HOME);
        }
        // keyboard plus touch screen (T-Deck Plus): a tap hides the ring, the next key brings it back
        lv_indev_t *touch = lv_indev_create();
        lv_indev_set_type(touch, LV_INDEV_TYPE_POINTER);
        lv_indev_set_read_cb(touch, touch_read);
        ui.inputDevicesChanged();
        key('n');
        key(LV_KEY_DOWN);
        expect(focused() && lv_obj_has_state(focused(), LV_STATE_FOCUS_KEY), "keys: ring on");
        tap(ui.nodeRows[2].row);
        expect(!lv_obj_has_flag(ui.nodeOv, LV_OBJ_FLAG_HIDDEN), "tap: node page");
        expect(!focused() || !lv_obj_has_state(focused(), LV_STATE_FOCUS_KEY), "tap: no ring");
        kshot("74_keys_touch_no_ring");
        key(LV_KEY_DOWN);
        expect(focused() && lv_obj_has_state(focused(), LV_STATE_FOCUS_KEY), "key after a tap: ring back");
        key(LV_KEY_ESC);
        expect(lv_obj_has_flag(ui.nodeOv, LV_OBJ_FLAG_HIDDEN) && focused() == ui.nodeRows[2].row &&
                   lv_obj_has_state(focused(), LV_STATE_FOCUS_KEY),
               "ESC: back on the tapped row, with the ring");
        ui.selectTab(HopticsUI::T_HOME);
        lv_obj_scroll_to_view_recursive(ui.homeLoc, LV_ANIM_OFF);
        pump(50);
        tap(ui.homeLoc);
        expect(!hidden(ui.locOv), "tap on Home's location card: the Location card");
        tap(ui.locGpsBtn);
        kshot("77_touch_location_gps_confirm");
        tap(lv_obj_get_child(lv_obj_get_child(ui.locOv, 0), 0));
        expect(hidden(ui.locOv), "tap on back: card closed");
        key(LV_KEY_DOWN); // keys last again (the ring is back), as the phone-mode shot expects

        ui.showPhoneMode(482913, false);
        pump(30);
        kshot("73_keys_phone_mode");
        printf("key navigation: %d failed checks\n", fails);
        // landscape: the fixed-position editor sits under the facts, beside the buttons
        ui.cbs.setFixedPosition = [](int32_t, int32_t, int32_t) { return true; };
        if (lv_obj_t *phone = ui.phoneScreen) {
            ui.phoneScreen = nullptr;
            lv_screen_load(ui.mainScreen);
            lv_obj_delete(phone);
        }
        ui.closeSettings();
        ui.openLocation();
        lv_obj_send_event(ui.locFixBtn, LV_EVENT_CLICKED, nullptr);
        pump(50);
        shot("79_location_fixed_editor");
        ui.closeLocation();
        if (fails)
            return 1;
    } else {
        // the Location card from Home's location card; this board has no GPS receiver
        if (lv_obj_t *phone = ui.phoneScreen) {
            ui.phoneScreen = nullptr;
            lv_screen_load(ui.mainScreen);
            lv_obj_delete(phone);
        }
        ui.closeSettings();
        ui.selectTab(HopticsUI::T_HOME);
        pump(50);
        lv_obj_send_event(ui.homeLoc, LV_EVENT_CLICKED, nullptr);
        pump(50);
        shot("78_location");
        ui.setGpsMode(1);
        ui.myFixTime = ui.nowTs - 25;
        ui.mySats = 7;
        ui.refreshLocation();
        pump(50);
        shot("78b_location_fix");
        // fixed position: the editor (starts from where we are), a bad latitude refused, then saved and cleared
        ui.setFixedPosition(false);
        ui.refreshLocation();
        lv_obj_send_event(ui.locFixBtn, LV_EVENT_CLICKED, nullptr);
        pump(50);
        shot("78c_location_fixed_editor");
        static int fixedCalls = 0, clearCalls = 0;
        ui.cbs.setFixedPosition = [](int32_t, int32_t, int32_t) { return ++fixedCalls > 0; };
        ui.cbs.clearFixedPosition = []() { return ++clearCalls > 0; };
        lv_textarea_set_text(ui.locFixLat, "91.5");
        lv_obj_send_event(ui.locFixSave, LV_EVENT_CLICKED, nullptr);
        pump(50);
        shot("78d_location_fixed_bad_lat");
        lv_textarea_set_text(ui.locFixLat, "37.77493");
        lv_textarea_set_text(ui.locFixLon, "-122.41942");
        lv_textarea_set_text(ui.locFixAlt, "61");
        lv_obj_send_event(ui.locFixSave, LV_EVENT_CLICKED, nullptr);
        pump(50);
        shot("78e_location_fixed_saved");
        printf("fixed position: %d set, saved state %d\n", fixedCalls, (int)ui.fixedPos);
        if (fixedCalls != 1 || !ui.fixedPos)
            return 1;
        lv_obj_send_event(ui.locFixBtn, LV_EVENT_CLICKED, nullptr);
        pump(50);
        lv_obj_send_event(ui.locFixClear, LV_EVENT_CLICKED, nullptr);
        pump(50);
        printf("fixed position: %d cleared, state %d\n", clearCalls, (int)ui.fixedPos);
        if (clearCalls != 1 || ui.fixedPos)
            return 1;
    }
    // ------------------------------------------------------------ catch-up with the stock screen: message actions,
    // quick messages, channels, node filter, signal finder, screen lock
    {
        int cf = 0;
        auto ck = [&](bool ok, const char *what) {
            if (!ok) {
                printf("CATCHUP FAIL: %s\n", what);
                cf++;
            }
        };
        // the button whose text contains s, anywhere under o
        std::function<lv_obj_t *(lv_obj_t *, const char *)> btn = [&](lv_obj_t *o, const char *s) -> lv_obj_t * {
            for (uint32_t i = 0; o && i < lv_obj_get_child_count(o); i++) {
                lv_obj_t *c = lv_obj_get_child(o, i);
                if (lv_obj_check_type(c, &lv_button_class) && lv_obj_get_child(c, 0) &&
                    lv_obj_check_type(lv_obj_get_child(c, 0), &lv_label_class) && strstr(lv_label_get_text(lv_obj_get_child(c, 0)), s))
                    return c;
                if (lv_obj_t *f = btn(c, s))
                    return f;
            }
            return nullptr;
        };
        auto shot = [&](const char *n) { // without a passing pop-up in the way
            lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
            ::shot(n);
        };
        auto press = [&](lv_obj_t *o, const char *s) {
            lv_obj_t *b = btn(o, s);
            ck(b != nullptr, s);
            if (b)
                lv_obj_send_event(b, LV_EVENT_CLICKED, nullptr);
            pump(50);
        };
        static HopticsUI::ChanInfo ch[8];
        for (auto &c : ch)
            c = HopticsUI::ChanInfo{};
        ch[0].on = ch[0].primary = true, ch[0].keyLen = 1, ch[0].key[0] = 1, ch[0].precision = 14;
        ch[1].on = true, snprintf(ch[1].name, 12, "Hikers"), ch[1].keyLen = 32, memset(ch[1].key, 0x5a, 32);
        ch[2].on = true, snprintf(ch[2].name, 12, "Ops"), ch[2].keyLen = 16, memset(ch[2].key, 7, 16), ch[2].muted = true;
        static uint32_t sentReply = 0, sentId = 900, asked = 0, delKey = 0;
        static bool sentEmoji = false, lockSaved = false;
        static std::string sentTxt;
        ui.cbs.getChannel = [](int i, HopticsUI::ChanInfo &o) { o = ch[i]; return true; };
        ui.cbs.saveChannel = [&](int i, const HopticsUI::ChanInfo &c) {
            ch[i] = c;
            ui.setChannel(i, c.name, c.on);
            ui.setChannelMuted(i, c.muted);
            return true;
        };
        ui.cbs.channelUrl = [](int) { return std::string("https://meshtastic.org/e/?add=true#CisSIFpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaGgZIaWtlcnM"); };
        ui.cbs.contactUrl = []() { return std::string("https://meshtastic.org/v/#CNSHy40KEiAKCSFhMWIyYzNkNBINQmx1ZmZzIFY0IEtpdBoEQkxGMQ"); };
        ui.cbs.randomBytes = [](uint8_t *o, size_t n) { for (size_t i = 0; i < n; i++) o[i] = (uint8_t)rand(); };
        ui.cbs.sendReply = [](uint32_t, const char *t, uint32_t r, bool e) { sentTxt = t; sentReply = r; sentEmoji = e; return ++sentId; };
        ui.cbs.sendText = [](uint32_t, const char *t) { sentTxt = t; sentReply = 0; return ++sentId; };
        ui.cbs.deleteChat = [](uint32_t k) { delKey = k; };
        ui.cbs.pingNode = [](uint32_t) { asked++; };
        static char didReset = 0;
        ui.cbs.reset = [](char w) { didReset = w; };
        ui.cbs.nodeFlag = [&](uint32_t n, char w, bool on) {
            const HopticsUI::Node *nd = ui.findNode(n);
            ui.setNodeFlags(n, w == 'F' ? on : nd->favorite, w == 'I' ? on : nd->ignored);
        };
        ui.cbs.setLock = [](bool on, uint32_t) { lockSaved = on; };
        ui.setChannelMuted(2, true);
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);

        // messages: hold one for its actions, react, reply
        ui.closeLocation();
        ui.addMessage(1, 0x11aa2204, now - 90, "Who has eyes on the trailhead?", 0, 7, true, 501);
        ui.openChat(1);
        pump(50);
        ui.openMsgSheet(ui.chatBubbles.size() - 1);
        pump(50);
        shot("80_message_actions");
        press(ui.sheetOv, "\xF0\x9F\x91\x8D");
        ck(!ui.sheetOv && sentEmoji && sentReply == 501, "a reaction goes out on the right message");
        ui.openMsgSheet(ui.chatBubbles.size() - 1);
        press(ui.sheetOv, "Reply");
        ck(ui.replyId == 501, "reply starts");
        lv_textarea_set_text(ui.chatInput, "I do, all clear up here");
        pump(50);
        shot("81_replying");
        lv_obj_send_event(ui.chatInput, LV_EVENT_READY, nullptr);
        ui.hideKeyboard();
        ck(!sentEmoji && sentReply == 501 && sentTxt == "I do, all clear up here" && !ui.replyId, "the reply carries the message's number");
        const uint32_t mineId = sentId;
        ck(ui.addReaction(1, mineId, 0x11aa2204, "\xE2\x9D\xA4\xEF\xB8\x8F", 6), "a heart comes in on my message");
        ck(!ui.addReaction(1, mineId, 0x11aa2204, "hello", 5), "text sent as a reaction is refused");
        ck(!ui.addReaction(1, mineId, 0x11aa2204, "\xF0\x9F", 2), "a cut-off emoji is refused");
        ck(!ui.addReaction(1, 424242, 0x11aa2204, "\xF0\x9F\x91\x8D", 4), "a reaction to a message that isn't here is a message");
        for (int i = 0; i < 100; i++)
            ui.addReaction(1, 501, 0x11aa2201, "\xF0\x9F\x91\x8D", 4);
        ck(ui.convPtr(1)->msgs.back().reacts.size() < 64 && ui.chatBubbles.size() == ui.convPtr(1)->msgs.size(), "a flood of reactions stops");
        ui.convPtr(1)->msgs[ui.convPtr(1)->msgs.size() - 2].reacts = "\xF0\x9F\x91\x8D \xF0\x9F\x91\x8D";
        ui.rebuildChatMessages();
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        shot("82_reply_and_reactions");
        ui.openQuick();
        pump(50);
        shot("83_quick_messages");
        press(ui.sheetOv, "On my way");
        ck(sentTxt == "On my way", "a quick message goes out");
        ui.openChatMenu();
        pump(50);
        shot("84_chat_menu");
        press(ui.sheetOv, "Mute this");
        ck(ch[1].muted && ch[1].keyLen == 32 && ch[1].key[5] == 0x5a, "muting keeps the key");
        for (int i = 0; i < 150; i++) // the open chat keeps one bubble per kept message
            ui.addMessage(1, i % 3 ? 0x11aa2204 : me, now, "flood", 0, 0, false, 1000 + i);
        ck(ui.chatBubbles.size() == ui.convPtr(1)->msgs.size() && lv_obj_get_child_count(ui.chatMsgs) == ui.chatBubbles.size(),
           "old bubbles leave with their messages");
        size_t mineN = 0;
        for (auto &m : ui.convPtr(1)->msgs)
            mineN += m.from == me;
        ck(ui.bubbleRefs.size() == mineN, "status labels stay in step");
        ui.openChatMenu();
        press(ui.sheetOv, "Delete these");
        shot("85_delete_ask");
        press(ui.sheetOv, "Delete");
        ck(delKey == 1 && !ui.convPtr(1) && ui.chatKey == UINT32_MAX, "the chat is gone");

        // nodes: search and filters
        ui.selectTab(HopticsUI::T_NODES);
        lv_textarea_set_text(ui.nodeFind, "ridge");
        ui.refreshNodes();
        ck(ui.sortedNodes.size() == 2, "search by name");
        lv_textarea_set_text(ui.nodeFind, "");
        ui.setNodeFlags(0x11aa2204, true, false);
        lv_dropdown_set_selected(ui.nodeFilterDd, HopticsUI::NF_FAV);
        ui.refreshNodes();
        ck(ui.sortedNodes.size() == 1 && ui.sortedNodes[0] == 0x11aa2204, "favourites");
        lv_dropdown_set_selected(ui.nodeFilterDd, HopticsUI::NF_DIRECT);
        ui.refreshNodes();
        shot("86_nodes_filtered");
        lv_dropdown_set_selected(ui.nodeFilterDd, HopticsUI::NF_ALL);
        ui.openNode(0x11aa2204);
        lv_obj_scroll_to_view_recursive(ui.nodeOvFav, LV_ANIM_OFF);
        shot("87_node_buttons");
        lv_obj_send_event(ui.nodeOvIgn, LV_EVENT_CLICKED, nullptr);
        press(ui.sheetOv, "Ignore it");
        ck(ui.findNode(0x11aa2204)->ignored && ui.findNode(0x11aa2204)->favorite, "ignored, still a favourite");
        // signal finder
        ui.lastChUtil = 10;
        ui.openSignal(0x11aa2204);
        press(ui.formOv, "Start");
        ck(asked >= 1 && ui.sigTimer, "it asks the node");
        for (int i = 0; i < 12; i++)
            ui.updateSignal(0x11aa2204, -98 + i * 3, -4 + i);
        shot("88_signal_finder");
        pump(100000);
        ck(!ui.sigTimer && asked == 15, "it stops by itself");
        ui.closeForm();
        ui.closeNode();

        // channels
        ui.openSettings();
        ui.showSettingsPage(HopticsUI::SI_CHANNELS);
        pump(50);
        shot("89_channels");
        ch[2].muted = false; // as a change in the phone app arrives: the list redraws, and the keys still work on it
        ui.setChannel(2, "Ops", true);
        pump(50);
        for (int i = 0; ui.keysOn && i < 4; i++)
            key(LV_KEY_DOWN);
        ck(!ui.keysOn || lv_group_get_obj_count(ui.keyGroup) == ui.scopeStops.size(), "keys follow the redrawn list");
        ui.openChannel(1);
        pump(50);
        shot("90_channel_edit");
        lv_textarea_set_text(ui.chnKey, "notakey");
        press(ui.formOv, "Save");
        ck(ch[1].keyLen == 32 && ui.formOv, "a bad key is refused");
        ui.closeForm();
        ui.openChannel(3);
        lv_textarea_set_text(ui.chnName, "Search");
        lv_dropdown_set_selected(ui.chnPos, 3);
        press(ui.formOv, "Save");
        ck(ch[3].on && ch[3].keyLen == 32 && ch[3].precision == 32 && !strcmp(ch[3].name, "Search"), "a new private channel");
        ui.openChannel(0);
        lv_dropdown_set_selected(ui.chnPos, 3);
        press(ui.formOv, "Save");
        ck(ch[0].precision == 15 && ch[0].keyLen == 1, "no exact position on a public channel");
        ch[0].precision = 14;
        ui.openChannel(0);
        press(ui.formOv, "Save");
        ck(ch[0].precision == 14, "a precision set in the phone app is left alone");
        ui.openChannel(1);
        lv_textarea_set_text(ui.chnName, "Hikers2");
        press(ui.formOv, "Share by QR");
        ck(!ui.sheetOv, "no QR of a key that is not saved yet");
        lv_textarea_set_text(ui.chnName, "Hikers");
        press(ui.formOv, "Share by QR");
        pump(500);
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        shot("91_channel_qr");
        ui.closeSheet();
        press(ui.formOv, "Remove this");
        press(ui.sheetOv, "Remove");
        ck(!ch[1].on && !ui.formOv, "removed");
        uint8_t raw[40];
        for (size_t n : {0, 1, 16, 32}) {
            uint8_t k[32];
            ui.cbs.randomBytes(k, 32);
            for (bool url : {false, true}) {
                const std::string s = b64Encode(k, n, url);
                ck(b64Decode(s.c_str(), raw, 32) == (int)n && !memcmp(raw, k, n), "base64 round trip");
            }
        }
        ck(b64Decode(b64Encode(raw, 33, false).c_str(), raw, 32) == -1, "a key that is too long is refused");
        ck(b64Decode("AQ=x", raw, 32) == -1 && b64Decode("A", raw, 32) == -1, "broken base64 is refused");
        lv_obj_add_flag(ui.toast, LV_OBJ_FLAG_HIDDEN);
        const size_t before = ui.convRef(2).msgs.size();
        ui.openChat(2);
        ui.sendText(std::string(150, 'x') + std::string(60, 'y'));
        ck(ui.convRef(2).msgs.size() == before && lv_textarea_get_text(ui.chatInput)[0], "too long: not sent, text kept");
        lv_textarea_set_text(ui.chatInput, "");
        ui.closeChat();
        ui.openQuickEditor();
        pump(50);
        shot("92_quick_editor");
        ui.closeForm();
        ui.closeSettings();

        // screen lock
        ui.setLock(true, 0);
        ui.lockNow();
        ck(!ui.lockOv, "no PIN chosen: never locked out");
        ui.openLockForm();
        lv_textarea_set_text(ui.lockPinTa, "246810");
        lv_obj_add_state(ui.lockSw, LV_STATE_CHECKED);
        pump(50);
        shot("93_lock_settings");
        press(ui.formOv, "Save");
        ck(lockSaved && ui.lockOn, "lock saved");
        ui.setAsleep(true);
        ui.addMessage(0, 0x11aa2204, now, "secret words", 0, 7, false, 77);
        ui.setAsleep(false);
        pump(50);
        shot("94_locked");
        ck(ui.isLocked(), "locked after sleep");
        ui.keyCommand(HopticsUI::KEY_CHATS);
        ck(ui.activeTab != HopticsUI::T_CHAT, "the M9's keys don't get past it");
        for (int t = 0; t < 5; t++)
            for (char c : std::string("111111"))
                ui.lockKey(c);
        shot("95_lock_wait");
        ck(ui.lockWait, "five wrong PINs: wait");
        for (char c : std::string("246810"))
            ui.lockKey(c);
        ck(ui.isLocked(), "the right PIN waits too");
        pump(31000);
        for (char c : std::string("246810"))
            ui.lockKey(c);
        pump(50);
        ck(!ui.isLocked(), "unlocked");
        ui.setLock(false, 246810);
        ui.setClock12(true);
        ui.selectTab(HopticsUI::T_HOME);
        ui.refreshStatusBar();
        shot("97b_clock_12h");
        ui.setClock12(false);
        ui.openReset('F');
        shot("98_factory_reset_ask");
        ui.closeSheet();
        ck(!didReset, "backing out resets nothing");
        ui.openReset('M');
        press(ui.sheetOv, "Yes, clear");
        ck(didReset == 'M' && ui.convs.empty(), "all messages gone");
        ui.addMessage(0, 0x11aa2204, now, "back again", 0, 7, true);
        ui.setTheme((ui.themeIdx + 1) % hoptics::TH_COUNT);
        ui.openChat(0);
        shot("96_chat_other_theme");
        ui.closeChat();
        printf("catch-up features: %d failed checks\n", cf);
        if (cf)
            return 1;
    }
    return panCheck();
}
