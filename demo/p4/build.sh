#!/usr/bin/env bash
# Builds the Hoptics P4 Console browser demo (CrowPanel Advanced 10.1", 1024x600) for the Try page:
#   out/hx-p4.wasm
# It is the console's real screen code (hoptics-p4 firmware/main/ui*.cpp and friends) with the console's own UI
# simulator stand-ins (firmware/tools/sim), on LVGL 9.3.0 as the firmware pins, in WebAssembly. p4demo.cpp is the
# only new code. Fetches hoptics-p4 at P4_REF unless P4 points at a checkout. Needs Zig (pip install ziglang).
# OUT=<dir> copies the module there (site/try/wasm). Rebuild after the console's screens change (bump P4_REF).
set -euo pipefail
cd "$(dirname "$0")"
P4_REF=${P4_REF:-692e6378859ee33bc063483409062947949e758e}   # 0.5.7-beta, the newest release
ZIG=${ZIG:-python3 -m ziglang}
B=build; mkdir -p $B out
if [ -z "${P4:-}" ]; then
  if [ "$(cat $B/p4.ref 2>/dev/null)" != "$P4_REF" ]; then
    rm -rf $B/p4; git init -q $B/p4
    git -C $B/p4 fetch -q --depth 1 https://github.com/Languskhan/hoptics-p4.git "$P4_REF" && git -C $B/p4 checkout -q FETCH_HEAD
    echo "$P4_REF" > $B/p4.ref; rm -rf $B/src
  fi
  P4=$PWD/$B/p4
fi
FW=$P4/firmware; SIM=$FW/tools/sim
L=$B/lvgl
[ -d "$L/src" ] || git clone -q --depth 1 -b v9.3.0 https://github.com/lvgl/lvgl.git "$L"
# A copy of the sources with four small changes for WebAssembly (the console's own tree is never touched):
#  - the emoji pack and the terrain are C arrays, not linker-embedded files
#  - the fake clock starts at the visitor's real time (hx_demo_boot_unix in p4demo.cpp)
#  - esp_restart() really restarts (hx_demo_restart in p4demo.cpp)
if [ ! -d $B/src ]; then
  mkdir -p $B/src/main $B/src/sim
  cp -r $FW/main/. $B/src/main/; cp -r $SIM/src/. $B/src/sim/
  sed -i 's|^extern const uint8_t emoji_start\[\].*|extern "C" const uint8_t hx_emoji_bin[]; extern "C" const unsigned hx_emoji_len;\n#define emoji_start hx_emoji_bin|; s|^extern const uint8_t emoji_end\[\].*|#define emoji_end (hx_emoji_bin + hx_emoji_len)|' $B/src/main/fonts.cpp
  sed -i 's|^extern const uint8_t dem_s\[\].*|extern "C" const uint8_t hx_dem_bin[]; extern "C" const unsigned hx_dem_len;\n#define dem_s hx_dem_bin|; s|^extern const uint8_t dem_e\[\].*|#define dem_e (hx_dem_bin + hx_dem_len)|' $B/src/main/ui_holo.cpp
  sed -i 's|^#define SIM_UNIX_AT_BOOT .*|extern uint32_t hx_demo_boot_unix;\n#define SIM_UNIX_AT_BOOT hx_demo_boot_unix|' $B/src/sim/sim.h
  # esp_restart() is ignored by the console's simulator; in the demo it asks the page to restart the console (so a new theme shows)
  sed -i 's|^extern "C" void esp_restart(void) {.*|extern "C" void hx_demo_restart(void);\nextern "C" void esp_restart(void) { hx_demo_restart(); }|' $B/src/sim/sim_platform.cpp
  # the simulator's map-tile coroutine (ucontext, only with SIM_TILES=1) doesn't exist in WebAssembly: the demo has no tasks
  if grep -q '#include <ucontext.h>' $B/src/sim/sim_platform.cpp; then
    perl -0pi -e 's|#include <ucontext\.h>.*?\nextern "C" void sim_task_run\(void\) \{[^\n]*\n|extern "C" void sim_task_create(void (*fn)(void *), const char *name) { (void)fn; (void)name; }\nextern "C" void sim_task_yield(void) {}\nextern "C" void sim_task_run(void) {}\n|s' $B/src/sim/sim_platform.cpp
    ! grep -q ucontext $B/src/sim/sim_platform.cpp || { echo "build.sh: the task stub didn't apply"; exit 1; }
  fi
  grep -q hx_emoji_bin $B/src/main/fonts.cpp && grep -q hx_dem_bin $B/src/main/ui_holo.cpp && grep -q hx_demo_boot_unix $B/src/sim/sim.h \
    && grep -q "esp_restart(void) { hx_demo_restart(); }" $B/src/sim/sim_platform.cpp \
    || { echo "build.sh: the source edits didn't apply (hoptics-p4 changed?)"; exit 1; }
  # the simulator's test names (edge cases and a few real call signs from the local mesh) become plain invented
  # ones, so a visitor sees an ordinary mesh: the Try page says everything in the demo is made up
  python3 - $B/src/sim <<'EOF2'
import sys, os
d = sys.argv[1]
names = [("Very Long Node Name For Testing", "Drew Fair Oaks T-Deck"), ("Ño Ñame ✓ émoji 📡", "Nico WisMesh Pocket"), ("Ño Ñame", "Nico WisMesh"),
    ("This is a deliberately long message to check wrapping in the chat bubbles: the quick brown fox jumps over the lazy dog, twice over, to fill the line.",
     "Net check-in tonight on #smf: reply with your node, your town and how many hops you see. Newcomers welcome, ask anything."),
    ("Ünïcödé test ✓ ✗ – “quotes” — and emoji 👍", "Thanks for the trace, I can see Folsom now 👍"),
    ("WARFish Base Repeater", "Granite Bay RPT"), ("RSTK UA Base RP", "Orangevale Ridge RPT"), ("R180 Repeater", "Loomis Hill RPT"),
    ("KO6MEZ Foothill \\xF0\\x9F\\x93\\xA1", "Foothill Relay"), ("slipknot-lv-repeater", "Fair Oaks Bluff RPT"),
    ("Very Long Repeater Name That Never Ends At All", "Cameron Park Summit"), ("AB0OO-909", "Natomas-obs"),
    ("KO6MEZ-Observer", "Foothill-obs"), ("Kesh-obs-909", "Ridge-obs"), ("A network name that is 32 chars", "Cafe Guest")]
for f in os.listdir(d):
    p = os.path.join(d, f); t = open(p, encoding="utf-8").read()
    for a, b in names: t = t.replace(a, b)
    open(p, "w", encoding="utf-8").write(t)
EOF2
  ! grep -q "KO6MEZ\|AB0OO\|Testing\"" $B/src/sim/*.cpp || { echo "build.sh: demo names didn't apply"; exit 1; }
  python3 - "$FW/main/fonts/emoji20.bin" hx_emoji $B/src/emoji.c "$FW/main/terrain/smf_dem.bin" hx_dem $B/src/dem.c <<'EOF'
import sys
a = sys.argv[1:]
for i in range(0, len(a), 3):
    data = open(a[i], 'rb').read()
    with open(a[i + 2], 'w') as f:
        f.write('const unsigned char %s_bin[] __attribute__((aligned(4))) = {' % a[i + 1])
        f.write(','.join(str(b) for b in data))
        f.write('};\nconst unsigned %s_len = %d;\n' % (a[i + 1], len(data)))
EOF
  # the themes' pictures (0.5.7-beta on), under the names the firmware's linker gives them
  python3 - $B/src/themes.s "$FW"/main/themes/*.jpg <<'EOF'
import os, sys
with open(sys.argv[1], 'w', newline='\n') as f:
    for p in sys.argv[2:]:
        n = '_binary_' + os.path.basename(p).replace('.', '_')
        f.write('.section .rodata.%s,"",@\n' % n)
        for e, body in (('_start', ['.byte ' + ','.join(map(str, open(p, 'rb').read()))]), ('_end', ['.byte 0'])):
            f.write('\n'.join(['.globl ' + n + e, '.type %s,@object' % (n + e), n + e + ':'] + body + ['.size %s, .-%s' % (n + e, n + e)]) + '\n')
EOF
fi
S=$B/src
T="-target wasm32-wasi"
# defines with quotes go in a forced-include header (they don't survive the parallel jobs' shell quoting)
printf '#define LV_CONF_KCONFIG_EXTERNAL_INCLUDE "sim_kconfig.h"\n#define HX_SIM_VER "%s"\n' \
  "$(sed -n 's/.*PROJECT_VER "\(.*\)".*/\1/p' $FW/CMakeLists.txt)" > $B/cfg.h
DEFS="-include $PWD/$B/cfg.h -DLV_LVGL_H_INCLUDE_SIMPLE"
INC="-I$S/sim -I$SIM/include -I$L -I$L/src -I$S/main"
TIME="-Dlocaltime_r=hx_localtime_r -Dmktime=hx_mktime -Dtzset=hx_tzset"   # WebAssembly has no time zones (see p4demo.cpp)
CC="$ZIG cc $T -Os -w $DEFS $INC"
CXX="$ZIG c++ $T -Os -w -std=gnu++17 -fno-exceptions -D_WASI_EMULATED_SIGNAL -include $PWD/../wasi_compat.h -include $PWD/p4_compat.h $DEFS $INC $TIME"
if [ ! -f $B/liblvgl93.a ]; then
  rm -rf $B/lv; mkdir -p $B/lv
  find "$L/src" -name '*.c' | xargs -P"${JOBS:-2}" -I{} sh -c 'f="$1"; $2 -c "$f" -o "$3/$(echo "$f" | md5sum | cut -c1-12).o"' _ {} "$CC" $B/lv
  $ZIG ar rcs $B/liblvgl93.a $B/lv/*.o
fi
O=$B/obj; rm -rf $O; mkdir -p $O
SRCS="$(ls $S/main/ui*.cpp) $S/main/tones.cpp $S/main/theme.cpp $S/main/fonts.cpp $S/main/map.cpp $S/main/chasqui.cpp $S/main/tz.cpp"
[ -f $S/main/prefs.cpp ] && SRCS="$SRCS $S/main/prefs.cpp"   # the Options page's settings (0.5.4-beta on)
for f in $(ls $S/sim/*.cpp | grep -v sim_main.cpp) $SRCS; do echo "$CXX -c $f -o $O/$(basename $f).o"; done > $B/cxx.jobs
for f in $S/main/hx_logo.c $S/main/fonts/*.c $S/emoji.c $S/dem.c $S/themes.s; do echo "$CC -c $f -o $O/c_$(basename $f).o"; done >> $B/cxx.jobs
xargs -P"${JOBS:-2}" -I{} sh -c '{}' < $B/cxx.jobs
$CXX -c p4demo.cpp -o $O/p4demo.o
$ZIG c++ $T -Os -mexec-model=reactor -Wl,--strip-all -Wl,--initial-memory=33554432 -Wl,--max-memory=134217728 \
  $O/*.o $B/liblvgl93.a -o out/hx-p4.wasm
ls -l out/hx-p4.wasm
if [ -n "${OUT:-}" ]; then mkdir -p "$OUT" && cp out/hx-p4.wasm "$OUT"/; fi
