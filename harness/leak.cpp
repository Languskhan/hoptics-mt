// Memory leak check for HopticsUI: opens and closes every screen over and over, and switches themes, then compares
// what is still allocated. Build it with -fsanitize=address (it asks ASan for the C++ heap). Exit code != 0: a leak.
#define private public
#include "graphics/view/TFT/HopticsUI.h"
#undef private
#include "lvgl.h"
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <string>
#include <vector>
extern "C" size_t __sanitizer_get_current_allocated_bytes(void);

static uint32_t ms = 0;
static uint32_t lvUsed(void)
{
    lv_mem_monitor_t m;
    lv_mem_monitor(&m);
    return (uint32_t)(m.total_size - m.free_size);
}
static uint32_t timers(void)
{
    uint32_t n = 0;
    for (lv_timer_t *t = lv_timer_get_next(NULL); t; t = lv_timer_get_next(t))
        n++;
    return n;
}

int main(int argc, char **argv)
{
    const int W = argc > 2 ? atoi(argv[1]) : 240, H = argc > 2 ? atoi(argv[2]) : 320;
    lv_init();
    lv_tick_set_cb([]() -> uint32_t { return ms; });
    lv_display_t *d = lv_display_create(W, H);
    static uint16_t buf[320 * 40];
    lv_display_set_buffers(d, buf, NULL, W * 40 * 2, LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(d, [](lv_display_t *d, const lv_area_t *, uint8_t *) { lv_display_flush_ready(d); });
    HopticsUI ui;
    uint32_t now = 1796000000;
    auto pump = [&](int t) {
        for (int i = 0; i < t; i += 50) {
            ms += 50;
            lv_timer_handler();
        }
        ui.tick(now += t / 1000);
    };
    const uint32_t me = 0xa1b2c3d4, other = 0x11aa2204;
    static HopticsUI::ChanInfo ch[8];
    ch[0].on = ch[0].primary = true, ch[0].keyLen = 1, ch[0].key[0] = 1;
    ch[1].on = true, snprintf(ch[1].name, 12, "Hikers"), ch[1].keyLen = 32;
    HopticsUI::Callbacks cb;
    uint32_t id = 900;
    cb.getChannel = [](int i, HopticsUI::ChanInfo &o) { o = ch[i]; return true; };
    cb.saveChannel = [](int, const HopticsUI::ChanInfo &) { return true; };
    cb.channelUrl = [](int) { return std::string("https://meshtastic.org/e/?add=true#CisSIFpaWlpaWlpaWlpaWlpaWlpa"); };
    cb.contactUrl = []() { return std::string("https://meshtastic.org/v/#CNSHy40KEiAKCSFhMWIyYzNkNBIN"); };
    cb.randomBytes = [](uint8_t *o, size_t n) { memset(o, 7, n); };
    cb.sendReply = [&](uint32_t, const char *, uint32_t, bool) { return ++id; };
    cb.sendText = [&](uint32_t, const char *) { return ++id; };
    cb.pingNode = [](uint32_t) {};
    cb.reset = [](char) {};
    cb.setLock = [](bool, uint32_t) {};
    cb.nodeFlag = [](uint32_t, char, bool) {};
    cb.sdInfo = [](uint64_t &t, uint64_t &u) { t = 32000000000ull, u = 1; return true; };
    cb.keyBackup = []() { return std::string("!a1b2c3d4.yml"); };
    cb.keyFiles = []() { return std::vector<std::string>{"!a1b2c3d4.yml", "old.yml"}; };
    cb.keyRestore = [](const std::string &) { return true; };
    cb.allGet = [](int i) { return std::string(i == 1 ? "text" : "1"); };
    cb.allLoaded = [](int) { return true; };
    cb.allRequest = [](int) {};
    cb.allSave = [](int, const std::vector<std::pair<int, std::string>> &) { return 0; };
    ui.setCallbacks(cb);
    ui.setAllSchema({"Device", "Security"}, {{0, "Role", HopticsUI::AK_ENUM, "A\nB", 0}, {0, "Zone", HopticsUI::AK_STR, "", 64},
                                             {1, "Managed", HopticsUI::AK_BOOL, "", 0}, {1, "Admin key 1", HopticsUI::AK_KEY, "", 44}});
    ui.setTime(now);
    ui.createBootScreen("2.8.3");
    ui.setMyNode(me);
    ui.upsertNode(me, 0, now, "HOPT", "Leak check", 0, true, false, 110);
    ui.upsertNode(other, 0, now, "OTHR", "Other", 0, true, false, 0);
    ui.updatePosition(me, 385816000, -1214944000, 70);
    ui.updatePosition(other, 385916000, -1214044000, 70);
    ui.setChannel(0, "", true);
    ui.setChannel(1, "Hikers", true);
    ui.setRadio(1, "US", 0, "LongFast", true, 3, 27, 906.875f);
    ui.buildMainScreen();
    lv_screen_load(ui.mainScreen);
    for (int i = 0; i < 60; i++) // the history is full before anything is measured
        ui.addMessage(1, other, now, "hello there", 0, HopticsUI::eUnread, false, 500 + i);

    struct Step {
        const char *name;
        std::function<void()> run;
    };
    const std::vector<Step> steps = {
        {"tabs", [&] { for (int t = 0; t < HopticsUI::T_COUNT; t++) ui.selectTab((HopticsUI::Tab)t), pump(100); }},
        {"settings pages", [&] { ui.openSettings(); for (int c = 0; c < HopticsUI::SI_ALL; c++) ui.showSettingsPage(c), pump(50); ui.closeSettings(); }},
        {"all settings", [&] { ui.openAllSettings(); for (int s : {1, 0}) ui.allShowSection(s), pump(50); ui.closeAllSettings(); }},
        {"keyboard", [&] { ui.openSettings(); ui.showKeyboard(ui.setLong); pump(50); ui.hideKeyboard(); ui.closeSettings(); }},
        {"chat", [&] { ui.openChat(1); pump(50); ui.closeChat(); }},
        {"message menu", [&] { ui.openChat(1); ui.openMsgSheet(ui.chatBubbles.size() - 1); pump(50); ui.closeSheet(); ui.openChatMenu(); pump(50); ui.closeSheet(); ui.closeChat(); }},
        {"quick messages", [&] { ui.openChat(1); ui.openQuick(); pump(50); ui.closeSheet(); ui.openQuickEditor(); pump(50); ui.closeForm(); ui.closeChat(); }},
        {"channel and QR", [&] { ui.openChannel(1); pump(50); ui.openChannelQr(1); pump(50); ui.closeSheet(); ui.closeForm(); ui.openContactQr(); pump(50); ui.closeSheet(); }},
        {"node page", [&] { ui.openNode(other); pump(50); ui.showTraceRoute(other, "HOPT > OTHR"); pump(50); ui.closeNode(); }},
        {"signal finder", [&] { ui.openSignal(other); ui.startSignal(); pump(500); ui.stopSignal(""); ui.closeForm(); }},
        {"location", [&] { ui.openLocation(); pump(50); ui.closeLocation(); }},
        {"sensors", [&] { ui.openEnv(); pump(50); ui.closeEnv(); }},
        {"screen lock", [&] { ui.openLockForm(); pump(50); ui.closeForm(); ui.setLock(true, 123456); ui.lockNow(); pump(50); ui.unlock(); ui.setLock(false, 0); }},
        {"keys", [&] { ui.openKeys(); pump(50); ui.closeSheet(); }},
        {"resets", [&] { ui.openReset('N'); pump(50); ui.closeSheet(); }},
        {"problem report", [&] { ui.openReport(false); pump(50); ui.closeReport(); }},
        {"web page data", [&] { std::string s; ui.buildSnapshotJson(s); }},
        {"toasts", [&] { for (int i = 0; i < 5; i++) ui.showToast("test", 500), pump(100); pump(1000); }},
        {"packets", [&] { for (int i = 0; i < 300; i++) ui.onPacket(other, 0xffffffff, 1 + i % 5, i % 4, -90, 4, now, i % 7 == 0); pump(1000); }},
        {"themes", [&] { for (int i = 0; i < hoptics::TH_COUNT; i++) ui.setTheme((ui.theme() + 1) % hoptics::TH_COUNT), pump(50); }},
    };
    int bad = 0;
    for (const Step &s : steps) {
        auto settle = [&] { pump(8000); }; // toasts and one-shot timers run out
        for (int i = 0; i < 8; i++) // first uses build things once, and rings fill
            s.run();
        settle();
        const long heap0 = (long)__sanitizer_get_current_allocated_bytes(), lv0 = lvUsed(), t0 = timers();
        const int N = 20;
        for (int i = 0; i < N; i++)
            s.run();
        settle();
        const long heap = (long)__sanitizer_get_current_allocated_bytes() - heap0, lv = (long)lvUsed() - lv0, tm = (long)timers() - t0;
        const bool leak = heap / N > 8 || lv / N > 8 || tm > 0; // per round, in bytes: below that it is one-off growth
        printf("%s %-16s after %d rounds: heap %+ld B, LVGL %+ld B, timers %+ld\n", leak ? "LEAK" : "ok  ", s.name, N, heap, lv, tm);
        bad += leak;
    }
    printf("leak check %dx%d: %d of %d screens leak\n", W, H, bad, (int)steps.size());
    return bad ? 1 : 0;
}
