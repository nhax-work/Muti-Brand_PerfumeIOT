#include "../../arduino/ScentStationValveDevice/TokenHistory.h"
using History = TokenHistory<3>;

constexpr bool remembersAndWraps() {
  History history;
  if (history.contains("a") || history.contains("")) return false;
  if (!history.set(0, "a") || !history.set(1, "b") || !history.set(2, "c")) return false;
  if (!history.contains("a") || !history.contains("b") || !history.contains("c")) return false;
  // Reusing ring slot 0 forgets only the oldest token, like overwriting 0.txt.
  if (!history.set(0, "d") || history.contains("a")) return false;
  return history.contains("b") && history.contains("c") && history.contains("d");
}
static_assert(remembersAndWraps(), "RAM history mirrors the durable ring and detects replay");

constexpr bool rejectsInvalidEntries() {
  History history;
  return !history.set(3, "a") && !history.contains("a") && !history.set(0, "") && !history.contains("");
}
static_assert(rejectsInvalidEntries(), "Out-of-range index and empty token never enter the history");

static_assert(History::hash("a") == 0xaf63dc4c8601ec8cULL, "FNV-1a 64-bit reference vector");
static_assert(History::hash("web-test-1") != History::hash("web-test-2"), "Similar tokens stay distinct");

static_assert(TokenHistory<500>::indexFromName("0.txt") == 0, "First ring file");
static_assert(TokenHistory<500>::indexFromName("499.txt") == 499, "Last ring file");
static_assert(TokenHistory<500>::indexFromName("500.txt") == -1, "File past the ring is ignored");
static_assert(TokenHistory<500>::indexFromName("99999999999.txt") == -1, "Overflow is ignored");
static_assert(TokenHistory<500>::indexFromName("12") == -1, "Missing suffix is ignored");
static_assert(TokenHistory<500>::indexFromName("12.txt.bak") == -1, "Trailing text is ignored");
static_assert(TokenHistory<500>::indexFromName(".txt") == -1, "Missing number is ignored");
