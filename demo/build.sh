#!/usr/bin/env bash
# Builds the Hoptics MT browser demo: the real screens (device-ui + patches/device-ui.patch) in WebAssembly, one
# module per board (each board's facts are fixed when it is compiled, as in the firmware):
#   out/hx-mt-v4kit.wasm  out/hx-mt-v4r8kit.wasm  (240x320)   out/hx-mt-tdeck.wasm  out/hx-mt-m9.wasm  (320x240)
#   out/hx-mt-g2.wasm (Station G2, Hoptics MT Lite: for its web page only)
# Needs Zig (pip install ziglang) for its clang + WASI libc. Fetches Meshtastic and device-ui at the commits
# .github/workflows/build.yml pins, unless DEVICE_UI points at a patched device-ui checkout already.
# OUT=<dir> copies the modules there (site/try/wasm).
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(cd .. && pwd)
ZIG=${ZIG:-python3 -m ziglang}
B=build; mkdir -p $B
if [ -z "${DEVICE_UI:-}" ]; then
  FW_REF=$(grep -oE "FIRMWARE_REF: .*'[0-9a-f]{40}'" "$ROOT/.github/workflows/build.yml" | grep -oE '[0-9a-f]{40}')
  if [ ! -f $B/fw/platformio.ini ]; then
    rm -rf $B/fw; git init -q $B/fw
    git -C $B/fw fetch -q --depth 1 https://github.com/meshtastic/firmware.git "$FW_REF" && git -C $B/fw checkout -q FETCH_HEAD
  fi
  DUI=$(grep -oE 'meshtastic/device-ui/archive/[0-9a-f]{40}\.zip' $B/fw/platformio.ini | head -1 | grep -oE '[0-9a-f]{40}')
  if [ ! -f $B/device-ui/.patched ] || [ "$ROOT/patches/device-ui.patch" -nt $B/device-ui/.patched ]; then
    rm -rf $B/device-ui; git init -q $B/device-ui
    git -C $B/device-ui fetch -q --depth 1 https://github.com/meshtastic/device-ui.git "$DUI" && git -C $B/device-ui checkout -q FETCH_HEAD
    git -C $B/device-ui apply --whitespace=nowarn "$ROOT/patches/device-ui.patch"
    touch $B/device-ui/.patched
  fi
  DEVICE_UI=$PWD/$B/device-ui
fi
D=$DEVICE_UI
L=$B/lvgl
[ -d "$L/src" ] || git clone -q --depth 1 -b v9.6.0 https://github.com/lvgl/lvgl.git "$L"
T="-target wasm32-wasi"
DEFS="-DLV_CONF_PATH=\"$PWD/lv_conf_demo.h\" -DHX_DUI_LV_CONF=\"$D/include/lv_conf.h\" -DLV_LVGL_H_INCLUDE_SIMPLE -DLV_USE_LIBINPUT=0"
DEFS="$DEFS -DLV_BUILD_TEST=0 -DRAM_SIZE=1432 -D__LINUX__ -DDEBUG_UNIT_TEST -DHX_DEMO -Wno-#warnings"
INC="-I$D/include -I$L -I$L/src"
CC="$ZIG cc $T -Os $DEFS $INC"
CXX="$ZIG c++ $T -Os -std=c++20 -fno-exceptions -include $PWD/wasi_compat.h -Wno-deprecated-declarations $DEFS $INC"
if [ ! -f $B/liblvgl.a ] || [ "$D/include/lv_conf.h" -nt $B/liblvgl.a ] || [ lv_conf_demo.h -nt $B/liblvgl.a ]; then
  rm -rf $B/lv; mkdir -p $B/lv
  find "$L/src" -name '*.c' | while read -r f; do $CC -c "$f" -o $B/lv/$(echo "$f" | md5sum | cut -c1-12).o; done
  $ZIG ar rcs $B/liblvgl.a $B/lv/*.o
fi
# boot pictures, one set per panel shape (the UI only shows art that matches the panel)
for S in 240x320 320x240; do
  A=$([ $S = 320x240 ] && echo _320x240 || echo "")
  H=$B/boot_$S/graphics/view/TFT; mkdir -p $H
  [ -f $H/HopticsBootBg.h ] || python3 "$ROOT/tools/png_to_lvgl.py" $H/HopticsBootBg.h "$ROOT/assets/boot_bg_ridgelines$A.png" \
    "$ROOT/assets/boot_bg_constellation$A.png" "$ROOT/assets/boot_bg_aurora$A.png" > /dev/null
  for f in 12 14 16 20; do
    o=$B/font${f}_$S.o; [ -f $o ] || $CC -I$D/generated/ui_$S -c $D/generated/ui_$S/ui_font_montserrat_$f.c -o $o
  done
done
# All Meshtastic settings: the table from the pinned firmware's protobufs, as build.yml makes it (nanopb's pb.h for them)
if [ -n "${FW:-}" ] || [ -d $B/fw/src/mesh/generated ]; then
  FW=${FW:-$B/fw}
  [ -d $B/nanopb ] || git clone -q --depth 1 -b 0.4.9.1 https://github.com/nanopb/nanopb.git $B/nanopb
  mkdir -p $B/allset/graphics/view/TFT
  [ -f $B/allset/graphics/view/TFT/HopticsAllSettings.h ] || python3 "$ROOT/tools/make_all_settings.py" "$FW/src/mesh/generated/meshtastic" $B/allset/graphics/view/TFT/HopticsAllSettings.h
  CXX="$CXX -I$PWD/$B/allset -I$FW/src/mesh/generated -I$B/nanopb"
fi
# the themes: pictures, their decoder (PNGdec, Apache-2.0) and the fixed-width letters
P=$B/PNGdec; mkdir -p $B/theme/graphics/view/TFT
[ -d "$P/src" ] || git clone -q --depth 1 -b 1.1.7 https://github.com/bitbank2/PNGdec.git "$P"
python3 "$ROOT/tools/make_theme_c.py" $B/theme/graphics/view/TFT/HopticsThemePng.h
for f in "$P"/src/*.c; do o=$B/png_$(basename "$f" .c).o; [ -f "$o" ] || $CC -w -I"$P/src" -c "$f" -o "$o"; done
[ -f $B/png_PNGdec.o ] || $CXX -w -I"$P/src" -c "$P/src/PNGdec.cpp" -o $B/png_PNGdec.o
$CXX -I$B/theme -I"$P/src" -c $D/source/graphics/TFT/HopticsThemes.cpp -o $B/themes.o
for f in 12 14 16; do [ -f $B/mono$f.o ] || $CC -w -c "$ROOT/assets/fonts/hx_mono_$f.c" -o $B/mono$f.o; done
BIG="-DHOPTICS_HISTORY=120 -DHOPTICS_SIGNAL_HISTORY=120 -DHOPTICS_NODE_ROWS=80 -DHOPTICS_MAX_NODES=500" # as build.yml
mkdir -p out
build() { # name, panel, board defines
  local N=$1 S=$2 F=$3 O=$B/$1; mkdir -p $O
  for m in HopticsUI HopticsReport HopticsReach; do
    $CXX -I$B/boot_$S $F -c $D/source/graphics/TFT/$m.cpp -o $O/$m.o
  done
  $CXX $F -c tiles_demo.cpp -o $O/tiles.o
  $CXX $F -c demo.cpp -o $O/demo.o
  $ZIG c++ $T -Os -mexec-model=reactor -Wl,--strip-all $O/*.o $B/themes.o $B/png_*.o $B/mono*.o $B/font*_$S.o $B/liblvgl.a -o out/hx-mt-$N.wasm
}
build v4kit 240x320 "-DHELTEC_V4"
build v4r8kit 240x320 "-DHELTEC_V4 -DHELTEC_V4_R8 $BIG"
build tdeck 320x240 "-DT_DECK -DT_DECK_PLUS $BIG"
build m9 320x240 "-DELECROW_ThinkNode_M9 $BIG"
# the Station G2 runs Hoptics MT Lite: no colour screen, only its web page (the demo runs it for the web page alone)
build g2 240x320 "-DSTATION_G2 -DHOPTICS_HEADLESS $BIG"
ls -l out
if [ -n "${OUT:-}" ]; then mkdir -p "$OUT" && cp out/*.wasm "$OUT"/; fi
