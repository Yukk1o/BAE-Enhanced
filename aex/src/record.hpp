#pragma once

#include "ae.hpp"

#include <algorithm>
#include <cstring>
#include <string>

namespace bae::ae {

// AE copies arbitrary parameters when a stream is set, a layer is duplicated
// or an undo record is made. No pointers or external files belong in them.
// Keep opaque, unrecognized payloads intact through copy and flatten.
constexpr std::size_t max_blob = max_record + 1;
constexpr View corrupt_data = L"BAE Controls 数据异常，已停止写入。";

template<class Memory>
PF_Handle make_record(Memory* memory, std::string_view bytes) {
    require(bytes.size() < max_blob, corrupt_data);
    auto handle = memory->host_new_handle(static_cast<A_HandleSize>(bytes.size() + 1));
    require(handle, L"无法分配端口记录。");
    auto data = static_cast<char*>(memory->host_lock_handle(handle));
    if (!data) {
        memory->host_dispose_handle(handle);
        throw Error{L"无法写入端口记录。"};
    }
    if (!bytes.empty()) std::memcpy(data, bytes.data(), bytes.size());
    data[bytes.size()] = '\0';
    memory->host_unlock_handle(handle);
    return handle;
}

template<class Memory>
std::string read_record(Memory* memory, PF_Handle handle) {
    if (!handle) return {};
    const auto size = static_cast<std::size_t>(memory->host_get_handle_size(handle));
    // Allocation sizes may have been rounded up by the host.
    require(size && size <= max_blob + 64, corrupt_data);
    const auto* data = static_cast<const char*>(memory->host_lock_handle(handle));
    require(data, corrupt_data);
    struct Unlock {
        Memory* memory;
        PF_Handle handle;
        ~Unlock() { memory->host_unlock_handle(handle); }
    } release{memory, handle};
    const auto end = std::find(data, data + std::min(size, max_blob), '\0');
    require(end != data + std::min(size, max_blob), corrupt_data);
    return {data, end};
}

inline std::string narrow_record(View text) {
    require(text.size() <= max_record && std::all_of(text.begin(), text.end(),
            [](wchar_t c){ return c >= 0x20 && c <= 0x7e; }), corrupt_data);
    std::string data;
    data.reserve(text.size());
    for (auto c : text) data += static_cast<char>(c);
    return data;
}

inline Text widen_record(std::string_view bytes) {
    require(bytes.size() <= max_record && std::all_of(bytes.begin(), bytes.end(),
            [](char c){ return c >= 0x20 && c <= 0x7e; }), corrupt_data);
    return {bytes.begin(), bytes.end()};
}

} // namespace bae::ae
