#!/usr/bin/env bash
# Builds ONNX Runtime's WebAssembly (what runs Tilawa's models: app/ui/tilawa-worker.ts) from its source, as the
# Android app ships it: F-Droid wants nothing ready-made in an app. Same code and options as the file in npm's
# onnxruntime-web, which the desktop packages keep using. tools/build-data.ts takes it from data/ort/.
#
# Usage: tools/build-ort.sh fetch   copies the source and downloads the libraries it's built with (checksums: its deps.txt)
#        tools/build-ort.sh build   builds, without the network, into data/ort/
#   ORT_SRC  a checkout of ONNX Runtime's tag v<onnxruntime-web's version> (default: cloned from GitHub)
#   WORK     build folder. Its path ends up in the file: the same bytes need the same path
#   JOBS     parallel compile jobs (default: nproc)
#
# The compiler is Debian's emscripten. Its version decides the bytes too, hence one pinned in docs/packaging.md.
# Needs: emscripten cmake ninja-build g++ git patch python3 nodejs

set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=${WORK:-/home/runner/work/ort-web}
JOBS=${JOBS:-$(nproc)}
SRC=$WORK/onnxruntime MIRROR=$WORK/mirror PROTOC=$WORK/protoc BUILD=$WORK/build
VERSION=$(sed -n 's/^ *"onnxruntime-web": "\(.*\)",*$/\1/p' "$ROOT/package.json")
# what the plain build for the CPU needs, of the libraries in deps.txt
DEPS=(abseil_cpp date eigen flatbuffers json microsoft_gsl mp11 onnx protobuf re2 safeint)

# the line of deps.txt for a library: its address, then its checksum
dep() { sed -n "s/^$1;\([^;]*\);\([0-9a-f]*\).*/\1 \2/p" "$SRC/cmake/deps.txt"; }

fetch() {
  rm -rf "$SRC"
  mkdir -p "$SRC" "$MIRROR"
  if [ -z "${ORT_SRC:-}" ]; then
    ORT_SRC=$WORK/checkout
    [ -d "$ORT_SRC" ] || git clone -q --depth 1 -b "v$VERSION" https://github.com/microsoft/onnxruntime.git "$ORT_SRC"
  fi
  # without git's data (the build would write its state into the file) nor the submodules, which this build doesn't use
  tar -C "$ORT_SRC" --exclude=./.git --exclude='./cmake/external/*/*' -cf - . | tar -C "$SRC" -xf -
  [ "$(cat "$SRC/VERSION_NUMBER")" = "$VERSION" ] || { echo "ONNX Runtime's source isn't $VERSION, package.json's onnxruntime-web" >&2; exit 1; }
  for name in "${DEPS[@]}"; do
    read -r url sha1 < <(dep "$name")
    file=$MIRROR/${url#https://}
    mkdir -p "$(dirname "$file")"
    [ -f "$file" ] || curl -fsSL --retry 3 -o "$file" "$url"
    echo "$sha1  $file" | sha1sum -c --quiet -
    echo "$name: checksum right"
  done
}

unpack() { # <library> <folder>: its own folder inside, printed
  read -r url _ < <(dep "$1")
  rm -rf "$2" && mkdir -p "$2"
  cmake -E chdir "$2" cmake -E tar xf "$MIRROR/${url#https://}"
  echo "$2"/*
}

build() {
  rm -rf "$BUILD" "$WORK/cache"
  mkdir -p "$WORK/cache"
  # protoc runs during the build: built here as well, where ONNX Runtime would download it ready-made
  if [ ! -x "$PROTOC/protoc" ]; then
    cmake -G Ninja -S "$(unpack protobuf "$WORK/protobuf")" -B "$PROTOC" -DCMAKE_BUILD_TYPE=Release \
      -Dprotobuf_BUILD_TESTS=OFF -Dprotobuf_FORCE_FETCH_DEPENDENCIES=ON \
      -DFETCHCONTENT_SOURCE_DIR_ABSL="$(unpack abseil_cpp "$WORK/abseil")"
    ninja -C "$PROTOC" -j "$JOBS" protoc
  fi

  # build.py looks for emscripten in its own copy of emsdk, which downloads it ready-made: Debian's goes there
  emsdk=$SRC/cmake/external/emsdk
  mkdir -p "$emsdk/upstream"
  printf '#!/bin/sh\n' > "$emsdk/emsdk"
  chmod +x "$emsdk/emsdk"
  ln -sfn /usr/share/emscripten "$emsdk/upstream/emscripten"
  # Debian fixes the cache of its own libraries, which lacks the ones for threads with link-time optimization
  export EM_CACHE=$WORK/cache EM_FROZEN_CACHE=0
  # closure-compiler only makes the small .mjs smaller, and Debian's is too old to read it
  sed -i 's/--closure 1/--closure 0/' "$SRC/cmake/onnxruntime_webassembly.cmake"

  # as npm's file is built (.github/workflows/linux-wasm-ci-build-and-test-workflow.yml there). NPM_CLI: asked for, not used
  (cd "$SRC" && python3 tools/ci_build/build.py --config Release --build_dir "$BUILD" --parallel "$JOBS" \
    --cmake_generator Ninja --skip_submodule_sync --skip_tests --allow_running_as_root --compile_no_warning_as_error \
    --build_wasm --enable_wasm_simd --enable_wasm_threads --enable_wasm_api_exception_catching --disable_rtti \
    --target onnxruntime_webassembly --path_to_protoc_exe "$PROTOC/protoc" --cmake_deps_mirror_dir "$MIRROR" \
    --cmake_extra_defines NODE_EXECUTABLE="$(command -v node)" NPM_CLI=/bin/false)

  mkdir -p "$ROOT/data/ort"
  install -m 644 "$BUILD"/Release/ort-wasm-simd-threaded.{mjs,wasm} "$SRC/LICENSE" "$ROOT/data/ort/"
  (cd "$ROOT/data/ort" && sha256sum ort-wasm-simd-threaded.*)
}

case "${1:-}" in
  fetch | build) "$1" ;;
  *) echo "usage: tools/build-ort.sh fetch|build" >&2; exit 1 ;;
esac
