#include "../../arduino/ScentStationValveDevice/FlowPolicy.h"
static_assert(parseFlowDuration("FOREVER").valid && parseFlowDuration("FOREVER").forever);
static_assert(parseFlowDuration("30").milliseconds == 30000);
static_assert(parseFlowDuration("4294967").milliseconds == 4294967000U);
static_assert(!parseFlowDuration("4294968").valid && !parseFlowDuration("99999999999999999999").valid);
static_assert(!parseFlowDuration("").valid && !parseFlowDuration("0").valid && !parseFlowDuration("-1").valid);
static_assert(!parseFlowDuration("1.5").valid && !parseFlowDuration("FOREVER!").valid);
static_assert(flowBurst(0, true) == 2000 && flowBurst(30000, false) == 2000);
static_assert(flowBurst(1000, false) == 1000 && flowBurst(0, false) == 0);
static_assert(flowRemaining(3000, 2000) == 1000 && flowRemaining(1000, 1000) == 0);
static_assert(flowRemaining(0, 2000) == 0);
