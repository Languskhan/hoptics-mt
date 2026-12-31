// Hoptics MT browser demo: the real screens (device-ui with patches/device-ui.patch) running in WebAssembly on
// made-up data, for the website's Try page. No radio, no network: this file stands in for Meshtastic the way the PC
// harness (harness/harness.cpp) does, with a live clock and a trickle of made-up traffic. The page (site/try/try.js)
// draws the frame buffer and passes in touches and keys. Every node, name and message is invented. MIT licence.
#include "graphics/view/TFT/HopticsThemes.h"
#include "graphics/view/TFT/HopticsReach.h"
#define private public // like the harness: the demo sets a few counters the firmware fills in over time
#include "graphics/view/TFT/HopticsUI.h"
#undef private
#include "lvgl.h"
#if __has_include("graphics/view/TFT/HopticsAllSettings.h") // built from the pinned protobufs (demo/build.sh)
#include "graphics/view/TFT/HopticsAllSettings.h"
#define HX_DEMO_ALL 1
#endif
#include <algorithm>
#include <cmath>
#include <map>
#include <string>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <deque>
#include <vector>

#define EXPORT(n) extern "C" __attribute__((export_name(n)))

namespace
{
int WD = 240, HT = 320;
uint16_t *fb = nullptr;
uint32_t fakeMs = 0;
HopticsUI *ui = nullptr;
const uint32_t me = 0xa1b2c3d4;

void flush_cb(lv_display_t *d, const lv_area_t *a, uint8_t *px)
{
    const uint16_t *s = (const uint16_t *)px;
    for (int y = a->y1; y <= a->y2; y++)
        for (int x = a->x1; x <= a->x2; x++)
            fb[y * WD + x] = *s++;
    lv_display_flush_ready(d);
}
uint32_t tick_cb(void) { return fakeMs; }
int tzSecs = 0; // the visitor's offset from UTC (WebAssembly's C library has no time zones: see localtime_r below)
uint32_t now(void) { return (uint32_t)time(nullptr); }

// ---- input, read by LVGL like the board's own drivers: a touch panel, a keyboard (keypad) and a trackball (encoder)
int32_t tx = 0, ty = 0;
bool tdown = false, tlatch = false; // tlatch: pressed since LVGL last looked (a tap shorter than a frame still counts)
void touchRead(lv_indev_t *, lv_indev_data_t *d)
{
    d->point.x = tx;
    d->point.y = ty;
    d->state = tdown || tlatch ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
    tlatch = false;
}
struct Ev {
    uint32_t key;
    int diff;
    bool pressed;
};
std::deque<Ev> kbdQ, encQ;
uint32_t kbdLast = 0, encLast = 0;
void kbdRead(lv_indev_t *, lv_indev_data_t *d)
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
void encRead(lv_indev_t *, lv_indev_data_t *d)
{
    if (!encQ.empty()) {
        const Ev &e = encQ.front();
        encLast = e.key ? e.key : encLast;
        d->enc_diff = (int16_t)e.diff;
        d->state = e.pressed ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
        encQ.pop_front();
        d->continue_reading = !encQ.empty();
    } else
        d->state = LV_INDEV_STATE_RELEASED;
    d->key = encLast;
}
bool hasKeys = false;

uint32_t seed = 12345;
uint32_t rnd(uint32_t n) { return (seed = seed * 1103515245u + 12345u) / 65536u % (n ? n : 1); }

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
};
const N ns[] = {
    {0x11aa2201, "RDGE", "Ridge Repeater", 2, 0, -78, 9.5f, 101, 386900000, -1211700000, 40},
    {0x11aa2202, "FLSM", "Lake Node", 0, 0, -96, 4.25f, 72, 386800000, -1211500000, 95},
    {0x11aa2203, "AUBN", "Ridge East", 11, 1, 0, 0, 101, 389000000, -1210700000, 300},
    {0x11aa2204, "HOME", "Home Base", 0, 0, -61, 11.0f, 100, 386500000, -1212600000, 12},
    {0x11aa2205, "TRK7", "Trail Tracker 7", 5, 2, 0, 0, 34, 0, 0, 1800},
    {0x11aa2206, "WX01", "Weather Station", 6, 1, 0, 0, 58, 386600000, -1212000000, 600},
    {0x11aa2207, "\xF0\x9F\x93\xA1", "Rooftop \xF0\x9F\x93\xA1 Gateway", 2, 0, -104, -6.5f, 101, 385800000, -1214400000, 150},
    {0x11aa2208, "CAMP", "Camp Kit", 0, 3, 0, 0, 12, 0, 0, 5400},
    {0x11aa2209, "HLTP", "Hilltop North", 0, 2, 0, 0, 80, 387900000, -1212400000, 2400},
    {0x11aa220a, "MOBL", "Mobile Unit", 1, 1, 0, 0, 66, 0, 0, 900},
};
const int kNodes = sizeof(ns) / sizeof(ns[0]);

// what you send gets answers a moment later, as it would on a real mesh
struct Later {
    uint32_t at, id;
    uint8_t status;
};
std::vector<Later> later;
uint32_t nextId = 100;

void packet(void)
{
    const N &n = ns[rnd(kNodes)];
    static const uint16_t ports[] = {3, 4, 67, 67, 5, 1, 3, 70, 71, 67};
    const uint16_t port = ports[rnd(10)];
    const int8_t hops = (int8_t)n.hops;
    ui->onPacket(n.num, 0xffffffff, port, hops, hops == 0 ? (int16_t)(n.rssi + (int)rnd(9) - 4) : 0,
                 hops == 0 ? n.snr + ((int)rnd(7) - 3) * 0.5f : 0, now(), rnd(8) == 0);
    ui->touchNode(n.num, now());
}
void chatter(void)
{
    static const struct {
        uint32_t conv, from;
        const char *text;
    } lines[] = {
        {1, 0x11aa2203, "Ridge East checking in, 2 hops and solid"},
        {0, 0x11aa2202, "Anyone near the lake? Testing a new antenna"},
        {1, 0x11aa2201, "Ridge solar at 100%, all good up here"},
        {2, 0x11aa2206, "Wind picking up, gusts 18 mph"},
        {0, 0x11aa2209, "Hilltop North on the air, how's my signal?"},
        {1, 0x11aa2205, "On the trail, 3 hops back to town"},
    };
    static unsigned i = 0;
    const auto &l = lines[i++ % (sizeof(lines) / sizeof(lines[0]))];
    ui->addMessage(l.conv, l.from, now(), l.text, 0, 7, false);
}


// ---- All Meshtastic settings: the real table (every Config / ModuleConfig field of the pinned firmware), with the
// values kept here as text, as the screen and the web page see them
#if HX_DEMO_ALL
std::vector<std::string> allVals;
void allInit(void)
{
    allVals.assign(hxall::NUM_FIELDS, "");
    for (int i = 0; i < hxall::NUM_FIELDS; i++) {
        const hxall::Field &f = hxall::FIELDS[i];
        allVals[i] = f.kind == hxall::STR || f.kind == hxall::SECRET ? "" : f.kind == hxall::IP ? "0.0.0.0" : "0";
    }
    auto set = [](const char *sec, const char *label, const char *v) {
        for (int i = 0; i < hxall::NUM_FIELDS; i++)
            if (!strcmp(hxall::SECTIONS[hxall::FIELDS[i].section].name, sec) && !strcmp(hxall::FIELDS[i].label, label))
                allVals[i] = v;
    };
    set("LoRa", "Use preset", "1");
    set("LoRa", "Hop limit", "3");
    set("LoRa", "Transmit enabled", "1");
    set("LoRa", "TX power (dBm)", "27");
    set("Bluetooth", "Enabled", "1");
    set("Bluetooth", "Fixed PIN", "123456");
    set("Position", "Smart broadcast", "1");
    set("Position", "Broadcast every (s)", "900");
    set("Device", "Node info every (s)", "10800");
    set("Network", "Wi-Fi", "1");
    set("Network", "Wi-Fi network", "Demo-WiFi");
    set("MQTT", "Server", "mqtt.meshtastic.org");
}
std::string schemaJson;
void jsonStr(std::string &o, const char *s) // as the firmware's web glue writes strings
{
    o += '"';
    for (const unsigned char *p = (const unsigned char *)s; p && *p; p++) {
        if (*p == '"' || *p == '\\')
            o += '\\', o += (char)*p;
        else if (*p < 0x20 || *p == '<') {
            char b[8];
            snprintf(b, sizeof(b), "\\u%04x", *p);
            o += b;
        } else
            o += (char)*p;
    }
    o += '"';
}
uint32_t saveId = 0;
#endif

enum Phase { P_NONE, P_BOOT, P_RUN } phase = P_NONE;
uint32_t bootAt = 0, nextPkt = 0, nextMsg = 0, lastTick = 0;
int bootStep = -1;

void startApp(void)
{
    const uint32_t t0 = now();
    ui->setMyNode(me);
    ui->upsertNode(me, 0, t0, "DEMO", "Hoptics Demo", 0, true, false, 110);
    ui->updatePosition(me, 386700000, -1212300000, 70);
    ui->updateMetrics(me, 87, 4.02f, 14.6f, 2.3f);
    ui->setChannel(0, "", true);
    ui->setChannel(1, "Hikers", true);
    ui->setChannel(2, "Ops", true);
    ui->setRadio(1, "US", 0, "LongFast", true, 3, 27, 906.875f);
    ui->setDeviceRole(0);
    ui->setUiConfig(153, 300, true);
    ui->setDeviceInfo("2.8.3 demo", 110, true, true);
    ui->setBluetoothEnabled(true);
    ui->setConnected(true);
    ui->setNetwork(true, true, (192) | (168 << 8) | (1 << 16) | (57u << 24), true, -58);
    for (const N &n : ns) {
        ui->upsertNode(n.num, 0, t0 - n.ago, n.s, n.l, n.role, true, false, 0);
        if (n.hops == 0)
            ui->updateSignal(n.num, n.rssi, n.snr);
        else
            ui->updateHops(n.num, n.hops);
        ui->updateMetrics(n.num, n.batt, 3.9f, 8.0f, 1.0f);
        if (n.lat)
            ui->updatePosition(n.num, n.lat, n.lon, 120);
    }
    ui->buildMainScreen();
    ui->setMapTiles(false); // the street map would need tiles from the internet: the demo shows the node map alone
    lv_screen_load(ui->mainScreen);
    // the hour so far, minute by minute
    uint32_t t = t0 - 3600;
    ui->lastMinute = t;
    for (int m = 0; m < 60; m++) {
        const int pk = 3 + (int)rnd(7) + (m > 40 ? 6 : 0);
        for (int p = 0; p < pk; p++) {
            const N &n = ns[rnd(kNodes)];
            static const uint16_t ports[] = {3, 4, 67, 67, 5, 1, 3, 70, 71, 67};
            ui->onPacket(n.num, 0xffffffff, ports[rnd(10)], (int8_t)n.hops, n.hops == 0 ? (int16_t)(n.rssi + (int)rnd(9) - 4) : 0,
                         n.hops == 0 ? n.snr + ((int)rnd(7) - 3) * 0.5f : 0, t + p, false);
        }
        ui->lastChUtil = 9 + (float)rnd(8) + (m > 40 ? 8 : 0);
        ui->lastAirUtil = 1.5f + rnd(20) / 10.0f;
        t += 60;
        ui->tick(t);
    }
    ui->addMessage(1, 0x11aa2204, t0 - 1500, "Net check-in tonight at 8 on Hikers", 0, 0, true);
    ui->addMessage(1, 0x11aa2201, t0 - 1400, "Ridge copies, solar at 100%", 0, 0, true);
    ui->addMessage(1, 0x11aa2203, t0 - 600, "Ridge East here, 2 hops but solid", 0, 7, true);
    ui->addMessage(0, 0x11aa2202, t0 - 3000, "anyone near the lake?", 0, 7, true);
    ui->addMessage(0x11aa2204, 0x11aa2204, t0 - 200, "Want to test range from the overlook tomorrow?", 0, 7, true);
    ui->tick(t0);
    ui->setWebPin(123456); // Settings > Connect shows it, as a real radio shows its own PIN for the web page
    ui->setWebChat(true); // the web page's chat is on in the demo (a radio asks its owner first)
    ui->selectTab(HopticsUI::T_HOME);
    phase = P_RUN;
    nextPkt = fakeMs + 2500;
    nextMsg = fakeMs + 15000;
}
} // namespace

// the screens show local time with localtime_r: here that is the visitor's, without a time zone database
extern "C" struct tm *localtime_r(const time_t *t, struct tm *out)
{
    const time_t x = *t + tzSecs;
    return gmtime_r(&x, out);
}

EXPORT("hx_init") int hx_init(int board, int w, int h, uint32_t randomSeed, int tzHours)
{
    (void)board; // each build is one board (HopticsBoard.h picks it at compile time)
    if (phase != P_NONE || w < 100 || h < 100 || w > 480 || h > 480 || tzHours < -12 || tzHours > 14)
        return 0;
    WD = w, HT = h;
    seed = randomSeed | 1;
    tzSecs = tzHours * 3600; // the visitor's time zone, so the clock on the screen matches theirs
    fb = (uint16_t *)calloc((size_t)WD * HT, 2);
    if (!fb)
        return 0;
    lv_init();
    lv_tick_set_cb(tick_cb);
    lv_display_t *d = lv_display_create(WD, HT);
    static uint16_t buf[480 * 40];
    lv_display_set_buffers(d, buf, nullptr, sizeof(buf), LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(d, flush_cb);
    lv_indev_t *t = lv_indev_create();
    lv_indev_set_type(t, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(t, touchRead);
    ui = new HopticsUI();
    HopticsUI::Callbacks cb;
    cb.sendText = [](uint32_t conv, const char *) {
        const uint32_t id = nextId++;
        later.push_back({fakeMs + 1400, id, HopticsUI::eHeard});
        if (conv > 8) // a direct message: acknowledged
            later.push_back({fakeMs + 2600, id, HopticsUI::eAcked});
        return id;
    };
#if HX_DEMO_ALL
    allInit();
    cb.allGet = [](int i) { return i >= 0 && i < (int)allVals.size() ? allVals[i] : std::string(); };
    cb.allLoaded = [](int) { return true; };
    cb.allRequest = [](int s) { ui->allSectionArrived(s); };
    cb.allSave = [](int, const std::vector<std::pair<int, std::string>> &ch) {
        for (auto &c : ch)
            if (c.first >= 0 && c.first < (int)allVals.size() && c.second.size() < 64)
                allVals[c.first] = c.second;
        return 0;
    };
#endif
    ui->setCallbacks(cb);
#if HX_DEMO_ALL
    {
        std::vector<std::string> names;
        std::vector<HopticsUI::AllSetting> fields;
        for (int s = 0; s < hxall::NUM_SECTIONS; s++)
            names.push_back(hxall::SECTIONS[s].name);
        schemaJson = "{\"kinds\":[\"bool\",\"num\",\"float\",\"str\",\"secret\",\"enum\",\"ip\"],\"sections\":[";
        for (size_t i = 0; i < names.size(); i++) {
            if (i)
                schemaJson += ',';
            jsonStr(schemaJson, names[i].c_str());
        }
        schemaJson += "],\"fields\":[";
        for (int i = 0; i < hxall::NUM_FIELDS; i++) {
            const hxall::Field &f = hxall::FIELDS[i];
            const uint8_t maxLen = f.kind == hxall::STR || f.kind == hxall::SECRET ? (uint8_t)(f.size - 1) : (uint8_t)0;
            fields.push_back({f.section, f.label, f.kind, f.opts ? f.opts : "", maxLen});
            char b[24];
            snprintf(b, sizeof(b), "%s[%u,", i ? "," : "", (unsigned)f.section);
            schemaJson += b;
            jsonStr(schemaJson, f.label);
            snprintf(b, sizeof(b), ",%u,", (unsigned)f.kind);
            schemaJson += b;
            jsonStr(schemaJson, f.opts ? f.opts : "");
            snprintf(b, sizeof(b), ",%u]", (unsigned)maxLen);
            schemaJson += b;
        }
        schemaJson += "],\"stamp\":1}";
        ui->setAllSchema(std::move(names), std::move(fields));
    }
#endif
    ui->setTime(now());
    ui->createBootScreen("2.8.3 demo");
    ui->setBootStatus("Starting...");
    phase = P_BOOT;
    bootAt = fakeMs;
    return 1;
}

EXPORT("hx_fb") uint16_t *hx_fb(void) { return fb; }

EXPORT("hx_frame") int hx_frame(uint32_t ms)
{
    if (phase == P_NONE || ms <= fakeMs)
        return 0;
    if (ms - fakeMs > 200)
        fakeMs = ms - 200;
    while (fakeMs < ms) {
        fakeMs = std::min(ms, fakeMs + 10);
        if (phase == P_BOOT) {
            static const char *const steps[] = {"Starting...", "Loading settings...", "Syncing 10 nodes...", "Starting the radio..."};
            const int s = (int)((fakeMs - bootAt) / 700);
            if (s != bootStep && s < 4) {
                bootStep = s;
                ui->setBootStatus(steps[s]);
            }
            if (fakeMs - bootAt > 2800)
                startApp();
        } else {
            for (size_t j = 0; j < later.size(); j++)
                if (later[j].at <= fakeMs) {
                    ui->setMessageStatus(later[j].id, later[j].status);
                    later.erase(later.begin() + j--);
                }
            if (fakeMs >= nextPkt) {
                packet();
                nextPkt = fakeMs + 1500 + rnd(5000);
            }
            if (fakeMs >= nextMsg) {
                chatter();
                nextMsg = fakeMs + 20000 + rnd(25000);
            }
            if (fakeMs - lastTick >= 1000) {
                lastTick = fakeMs;
                ui->tick(now());
            }
            ui->service();
        }
    }
    lv_timer_handler();
    return 1;
}

EXPORT("hx_touch") void hx_touch(int x, int y, int down)
{
    tx = std::max(0, std::min(WD - 1, x));
    ty = std::max(0, std::min(HT - 1, y));
    if (down && !tdown)
        tlatch = true;
    tdown = down != 0;
}

// the same key numbers as the Hoptics-MC demo, turned into what device-ui's keyboard and trackball drivers send
EXPORT("hx_key") void hx_key(uint32_t k)
{
    if (phase != P_RUN || k == 0 || (k >= 0xD800 && k < 0xE000))
        return;
    if (!hasKeys) { // the first key: a keyboard "came up", as on a board whose keyboard starts after the screen
#if defined(T_DECK) || defined(ELECROW_ThinkNode_M9)
        lv_indev_t *kbd = lv_indev_create();
        lv_indev_set_type(kbd, LV_INDEV_TYPE_KEYPAD);
        lv_indev_set_read_cb(kbd, kbdRead);
        lv_indev_t *enc = lv_indev_create();
        lv_indev_set_type(enc, LV_INDEV_TYPE_ENCODER);
        lv_indev_set_read_cb(enc, encRead);
        ui->inputDevicesChanged();
#endif
        hasKeys = true;
    }
    if (k >= 0x110100 && k < 0x110100 + HopticsUI::T_COUNT + 1) { // a tab: Hoptics-MC's order, then Stats
        static const HopticsUI::Tab map[] = {HopticsUI::T_HOME, HopticsUI::T_MAP, HopticsUI::T_LIVE, HopticsUI::T_NODES,
                                             HopticsUI::T_CHAT, HopticsUI::T_STATS, HopticsUI::T_STATS};
        ui->selectTab(map[k - 0x110100]);
        return;
    }
#if defined(T_DECK) || defined(ELECROW_ThinkNode_M9)
    uint32_t lk;
    switch (k) {
    case 0x110000: // up / down: the trackball turning
    case 0x110001:
        if (encQ.size() < 64)
            encQ.push_back({0, k == 0x110000 ? -1 : 1, false});
        return;
    case 0x110002: // left / right: the trackball's LV_KEY_DOWN / LV_KEY_UP (device-ui's encoder driver)
        lk = LV_KEY_DOWN;
        break;
    case 0x110003:
        lk = LV_KEY_UP;
        break;
    case 0x110004:
        lk = LV_KEY_ENTER;
        break;
    case 0x110005:
        lk = LV_KEY_ESC;
        break;
    case 0x110007:
        lk = LV_KEY_BACKSPACE;
        break;
    case 0x110008:
        lk = LV_KEY_NEXT;
        break;
    case 0x110006:
        ui->selectTab(HopticsUI::T_HOME);
        return;
    default:
        if (k >= 0x110000 || k > 0x7e || k < 0x20)
            return; // the radio's keyboard has no other keys
        lk = k;
    }
    if (kbdQ.size() > 64 || encQ.size() > 64)
        return; // keys faster than the screen takes them: drop, don't grow
    if (k >= 0x110002 && k <= 0x110003) { // left / right roll the trackball; Enter is the keyboard's (it sends a message)
        encQ.push_back({lk, 0, true});
        encQ.push_back({lk, 0, false});
    } else {
        kbdQ.push_back({lk, 0, true});
        kbdQ.push_back({lk, 0, false});
    }
#else
    // touch kits: typing goes through the on-screen keyboard; the Back button goes back
    if (k == 0x110005)
        ui->goBack();
#endif
}

// ---- the web dashboard demo (site/try/web-mt.js): the same answers the radio's web server gives, from this demo
static std::string webIn, webOut;
// room for a request body of n bytes (the page copies it in, then calls hx_web)
EXPORT("hx_web_in") char *hx_web_in(uint32_t n)
{
    if (n > 4096)
        return nullptr;
    webIn.assign(n, '\0');
    return &webIn[0];
}
EXPORT("hx_web_out") const char *hx_web_out(void) { return webOut.data(); }
EXPORT("hx_web_len") uint32_t hx_web_len(void) { return (uint32_t)webOut.size(); }
// what: 0 the snapshot (/json/hoptics), 1 settings table, 2 settings values, 3 send a channel message ("<ch>\n<text>"),
// 4 save settings, 5 a node tool ("<op>\t<node hex>[\t<0|1>]"). Returns an HTTP status; the answer is in hx_web_out
EXPORT("hx_web") int hx_web(int what)
{
    webOut.clear();
    if (phase != P_RUN) {
        webOut = "{\"error\":\"starting\"}";
        return 503;
    }
    switch (what) {
    case 0:
        ui->buildSnapshotJson(webOut);
        return 200;
#if HX_DEMO_ALL
    case 1:
        webOut = schemaJson;
        return 200;
    case 2: {
        std::string &o = webOut;
        o = "{\"loaded\":[";
        for (int i = 0; i < hxall::NUM_SECTIONS; i++)
            o += i ? ",1" : "1";
        o += "],\"v\":[";
        for (size_t i = 0; i < allVals.size(); i++) {
            if (i)
                o += ',';
            jsonStr(o, allVals[i].c_str());
        }
        o += "],\"user\":{\"long\":\"Hoptics Demo\",\"short\":\"DEMO\"},\"ch0\":{\"up\":false,\"down\":false}";
        char b[64];
        snprintf(b, sizeof(b), ",\"save\":{\"id\":%u,\"rc\":0}}", (unsigned)saveId);
        o += b;
        return 200;
    }
    case 4: { // "S\t<section>" then "<field>\t<value>" lines, as the firmware takes them (others are just accepted)
        size_t at = 0;
        bool first = true;
        while (at < webIn.size()) {
            size_t nl = webIn.find('\n', at);
            if (nl == std::string::npos)
                nl = webIn.size();
            const std::string line = webIn.substr(at, nl - at);
            at = nl + 1;
            if (first) {
                first = false;
                continue;
            }
            const size_t tab = line.find('\t');
            if (tab == std::string::npos || tab == 0 || tab > 4)
                continue;
            const int f = atoi(line.substr(0, tab).c_str());
            const std::string v = line.substr(tab + 1);
            if (f >= 0 && f < (int)allVals.size() && v.size() < 64)
                allVals[f] = v;
        }
        char b[40];
        snprintf(b, sizeof(b), "{\"ok\":1,\"id\":%u}", (unsigned)++saveId);
        webOut = b;
        return 200;
    }
#endif
    case 3: {
        if (webIn.size() < 3 || webIn.size() > 202 || webIn[1] != '\n' || webIn[0] < '0' || webIn[0] > '2') {
            webOut = "{\"error\":\"Bad channel\"}";
            return 400;
        }
        for (size_t i = 2; i < webIn.size(); i++)
            if ((unsigned char)webIn[i] < 0x20) {
                webOut = "{\"error\":\"Type 1 to 200 bytes of text, no control characters\"}";
                return 400;
            }
        const uint32_t id = nextId++;
        ui->addMessage((uint32_t)(webIn[0] - '0'), me, now(), webIn.c_str() + 2, id, HopticsUI::eDefault, false);
        later.push_back({fakeMs + 1400, id, HopticsUI::eHeard});
        webOut = "{\"ok\":1}";
        return 202;
    }
    case 5:
        webOut = "{\"ok\":1}";
        return 202;
    default:
        webOut = "{\"error\":\"not in the demo\"}";
        return 404;
    }
}

// a theme by its number (HopticsThemes.h), as if picked in Settings, shown on Home; any other number changes nothing.
// Returns the theme in use.
EXPORT("hx_theme") int hx_theme(int t)
{
    if (phase == P_RUN && t >= 0 && t < hoptics::TH_COUNT) {
        ui->setTheme(t);
        hx_key(0x110100);
    }
    return ui ? ui->themeIdx : 0;
}
