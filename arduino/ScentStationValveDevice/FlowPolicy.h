#pragma once
#include <stdint.h>

struct FlowRequest { bool valid; bool forever; uint32_t milliseconds; };
constexpr FlowRequest parseFlowDuration(const char* text) {
  const char* word = "FOREVER";
  unsigned i = 0;
  while (text[i] && word[i] && text[i] == word[i]) ++i;
  if (!text[i] && !word[i]) return {true, true, 0};
  uint32_t seconds = 0;
  if (!*text) return {false, false, 0};
  for (const char* p = text; *p; ++p) {
    if (*p < '0' || *p > '9' || seconds > 429496) return {false, false, 0};
    seconds = seconds * 10 + (*p - '0');
    if (seconds > 4294967) return {false, false, 0};
  }
  return {seconds > 0, false, seconds * 1000};
}
constexpr uint32_t flowBurst(uint32_t remaining, bool forever) {
  return forever || remaining >= 2000 ? 2000 : remaining;
}
constexpr uint32_t flowRemaining(uint32_t remaining, uint32_t consumed) {
  return consumed >= remaining ? 0 : remaining - consumed;
}
