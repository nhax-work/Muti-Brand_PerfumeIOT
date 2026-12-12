#pragma once
#include <stddef.h>
#include <stdint.h>

// RAM index of the replay history. LittleFS stays the durable copy; scanning its
// files per command blocked the loop for seconds and the backend gave up waiting.
// Entry N mirrors /history/N.txt, so overwriting a ring slot forgets the same token.
template <uint16_t SIZE>
class TokenHistory {
 public:
  static constexpr int INVALID_INDEX = -1;

  // 64-bit FNV-1a. Zero marks an empty entry. Commands are signature-checked first;
  // a collision can only refuse a command, never let a replay through.
  static constexpr uint64_t hash(const char* token) {
    uint64_t value = 14695981039346656037ULL;
    for (; *token; ++token) {
      value ^= static_cast<uint8_t>(*token);
      value *= 1099511628211ULL;
    }
    return value ? value : 1;
  }

  // "12.txt" -> 12; anything not written by the firmware is INVALID_INDEX.
  static constexpr int indexFromName(const char* name) {
    if (*name < '0' || *name > '9') return INVALID_INDEX;
    uint32_t index = 0;
    for (; *name >= '0' && *name <= '9'; ++name) {
      index = index * 10 + static_cast<uint32_t>(*name - '0');
      if (index >= SIZE) return INVALID_INDEX;
    }
    const char* suffix = ".txt";
    for (; *suffix; ++suffix, ++name) if (*name != *suffix) return INVALID_INDEX;
    return *name ? INVALID_INDEX : static_cast<int>(index);
  }

  constexpr bool set(uint16_t index, const char* token) {
    if (index >= SIZE || !*token) return false;
    hashes_[index] = hash(token);
    return true;
  }

  constexpr bool contains(const char* token) const {
    if (!*token) return false;
    const uint64_t wanted = hash(token);
    for (uint16_t i = 0; i < SIZE; ++i) if (hashes_[i] == wanted) return true;
    return false;
  }

 private:
  uint64_t hashes_[SIZE] = {};
};
