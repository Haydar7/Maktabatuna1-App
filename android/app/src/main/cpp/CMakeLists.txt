cmake_minimum_required(VERSION 3.22.1)
project("maktabatuna_llama" VERSION 1.0.0 LANGUAGES C CXX)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Pinned upstream llama.cpp source tree (fetched via `npm run llama:fetch`).
set(LLAMA_SRC "${CMAKE_CURRENT_LIST_DIR}/vendor/llama.cpp")
if(NOT EXISTS "${LLAMA_SRC}/CMakeLists.txt")
    message(FATAL_ERROR
        "llama.cpp source not found at ${LLAMA_SRC}. "
        "Run `npm run llama:fetch` to fetch pinned v1.2.0 (7b923e60af99239b876f33c192b736623ab573cf)."
    )
endif()

# Conservative, ARMv8.0-safe defaults matching our research conclusions:
# - CPU ARM64 baseline (no Vulkan/OpenCL/Hexagon SDK hard dependency).
# - OpenMP OFF by default to avoid libomp.so bloat & thermal/TTS contention on big.LITTLE.
# - KleidiAI & ALL_VARIANTS opt-in via CMake/Gradle properties.
# - Core libllama C API only (LLAMA_BUILD_COMMON=OFF keeps APK lean and compile times fast).
option(MAKTABATUNA_LLAMA_KLEIDIAI "Enable Arm KleidiAI kernels on ARM64" OFF)
option(MAKTABATUNA_LLAMA_ALL_VARIANTS "Build runtime-dispatched CPU ISA variants" OFF)

set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_APP OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)
set(GGML_VULKAN OFF CACHE BOOL "" FORCE)
set(GGML_OPENCL OFF CACHE BOOL "" FORCE)
set(GGML_CUDA OFF CACHE BOOL "" FORCE)
set(GGML_METAL OFF CACHE BOOL "" FORCE)

if(DEFINED ANDROID_ABI)
    if(ANDROID_ABI STREQUAL "arm64-v8a")
        set(GGML_SYSTEM_ARCH "ARM" CACHE STRING "" FORCE)
        set(GGML_CPU_KLEIDIAI ${MAKTABATUNA_LLAMA_KLEIDIAI} CACHE BOOL "" FORCE)
        if(MAKTABATUNA_LLAMA_ALL_VARIANTS)
            set(BUILD_SHARED_LIBS ON CACHE BOOL "" FORCE)
            set(GGML_BACKEND_DL ON CACHE BOOL "" FORCE)
            set(GGML_CPU_ALL_VARIANTS ON CACHE BOOL "" FORCE)
        endif()
    elseif(ANDROID_ABI STREQUAL "x86_64")
        set(GGML_SYSTEM_ARCH "x86" CACHE STRING "" FORCE)
        set(GGML_CPU_KLEIDIAI OFF CACHE BOOL "" FORCE)
    else()
        message(FATAL_ERROR "Unsupported ABI for Maktabatuna llama.cpp: ${ANDROID_ABI}")
    endif()
endif()

add_subdirectory("${LLAMA_SRC}" "${CMAKE_CURRENT_BINARY_DIR}/build-llama" EXCLUDE_FROM_ALL)

add_library(${PROJECT_NAME} SHARED
    maktabatuna_llama_jni.cpp
)

target_compile_options(${PROJECT_NAME} PRIVATE
    -O3
    -fvisibility=hidden
    -Wall
    -Wextra
)

if(MAKTABATUNA_LLAMA_ALL_VARIANTS AND DEFINED ANDROID_ABI AND ANDROID_ABI STREQUAL "arm64-v8a")
    target_compile_definitions(${PROJECT_NAME} PRIVATE MAKTABATUNA_GGML_BACKEND_DL=1)
endif()

target_include_directories(${PROJECT_NAME} PRIVATE
    "${LLAMA_SRC}/include"
    "${LLAMA_SRC}/ggml/include"
)

target_link_libraries(${PROJECT_NAME} PRIVATE
    llama
    android
    log
)

if(ANDROID)
    target_link_options(${PROJECT_NAME} PRIVATE
        "-Wl,-z,max-page-size=16384"
        "-Wl,-z,common-page-size=16384"
    )
endif()
