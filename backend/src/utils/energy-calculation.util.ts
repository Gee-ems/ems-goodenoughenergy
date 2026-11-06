/**
 * Energy Calculation Utility
 *
 * Implements business requirements for BESS Energy Difference calculations:
 * 1. Date-range calculations use lifetime cumulative PCS counters (pcs.ai_sum_chg_cap / pcs.ai_sum_dis_cap).
 * 2. Per-BESS differences are computed independently, then summed across assets (no averaging).
 * 3. For single local calendar-day ranges only, when the first in-range sample is after local midnight
 *    and has a valid daily PCS register (pcs.ai_day_chg_cap / pcs.ai_day_dis_cap):
 *    Delta = (last accumChargeEnergy - first accumChargeEnergy) + first todayChargeEnergy.
 * 4. Counter resets (last < first) are detected and treated as anomalous/invalid (null)
 *    to prevent displaying negative energy as a valid KPI.
 */

export interface ComputeBessEnergyOptions {
  firstCharge: number | null | undefined;
  lastCharge: number | null | undefined;
  firstDischarge: number | null | undefined;
  lastDischarge: number | null | undefined;
  firstTodayCharge?: number | null | undefined;
  firstTodayDischarge?: number | null | undefined;
  firstChargeTime?: Date | string | null | undefined;
  firstDischargeTime?: Date | string | null | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  siteTimezone?: string | null | undefined;
}

export interface BessEnergyDifferenceResult {
  chargeDiff: number | null;
  dischargeDiff: number | null;
  isChargeReset: boolean;
  isDischargeReset: boolean;
  isChargeCompensated: boolean;
  isDischargeCompensated: boolean;
}

/**
 * Checks whether [from, to) represents a single calendar day in site local timezone.
 * Supports half-open [midnight, next midnight) as well as legacy [midnight, 23:59:59.999].
 */
export function isSingleLocalCalendarDay(
  from: Date | undefined,
  to: Date | undefined,
  timeZone: string = 'Asia/Kolkata'
): boolean {
  if (!from || !to) return false;
  const diffMs = to.getTime() - from.getTime();
  // A single calendar day must be between 1 hour and 25 hours (allowing 1h DST change)
  if (diffMs <= 0 || diffMs > 25 * 60 * 60 * 1000) return false;

  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const fromDateStr = fmt.format(from);
    // Use to - 1ms so that next-day midnight falls back to the selected day
    const endDateStr = fmt.format(new Date(to.getTime() - 1));
    return fromDateStr === endDateStr;
  } catch {
    return false;
  }
}

/**
 * Checks whether a telemetry sample's timestamp belongs to the same local calendar day as the query range start.
 */
export function isSampleOnTargetDay(
  sampleTime: Date | string | null | undefined,
  targetDayFrom: Date | undefined,
  timeZone: string = 'Asia/Kolkata'
): boolean {
  if (!sampleTime || !targetDayFrom) return false;
  try {
    const sDate = sampleTime instanceof Date ? sampleTime : new Date(sampleTime);
    if (isNaN(sDate.getTime())) return false;

    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(sDate) === fmt.format(targetDayFrom);
  } catch {
    return false;
  }
}

/**
 * Computes energy difference for a single BESS asset.
 */
export function computeBessEnergyDifference(
  options: ComputeBessEnergyOptions
): BessEnergyDifferenceResult {
  const {
    firstCharge,
    lastCharge,
    firstDischarge,
    lastDischarge,
    firstTodayCharge,
    firstTodayDischarge,
    firstChargeTime,
    firstDischargeTime,
    from,
    to,
    siteTimezone,
  } = options;

  const tz = siteTimezone || 'Asia/Kolkata';
  const isSingleDay = isSingleLocalCalendarDay(from, to, tz);

  const round2 = (n: number | null): number | null =>
    n != null && !isNaN(n) ? Math.round(n * 100) / 100 : null;

  // 1. Charge Calculation
  let chargeDiff: number | null = null;
  let isChargeReset = false;
  let isChargeCompensated = false;

  if (firstCharge != null && lastCharge != null && !isNaN(firstCharge) && !isNaN(lastCharge)) {
    const fC = Number(firstCharge);
    const lC = Number(lastCharge);

    if (lC < fC) {
      // Counter reset / rollover detected
      isChargeReset = true;
      chargeDiff = null;
    } else {
      const rawDelta = lC - fC;
      const canCompensate =
        isSingleDay &&
        isSampleOnTargetDay(firstChargeTime, from, tz) &&
        firstTodayCharge != null &&
        !isNaN(Number(firstTodayCharge)) &&
        Number(firstTodayCharge) >= 0;

      if (canCompensate) {
        chargeDiff = round2(rawDelta + Number(firstTodayCharge));
        isChargeCompensated = true;
      } else {
        chargeDiff = round2(rawDelta);
      }
    }
  }

  // 2. Discharge Calculation
  let dischargeDiff: number | null = null;
  let isDischargeReset = false;
  let isDischargeCompensated = false;

  if (
    firstDischarge != null &&
    lastDischarge != null &&
    !isNaN(firstDischarge) &&
    !isNaN(lastDischarge)
  ) {
    const fD = Number(firstDischarge);
    const lD = Number(lastDischarge);

    if (lD < fD) {
      // Counter reset / rollover detected
      isDischargeReset = true;
      dischargeDiff = null;
    } else {
      const rawDelta = lD - fD;
      const canCompensate =
        isSingleDay &&
        isSampleOnTargetDay(firstDischargeTime, from, tz) &&
        firstTodayDischarge != null &&
        !isNaN(Number(firstTodayDischarge)) &&
        Number(firstTodayDischarge) >= 0;

      if (canCompensate) {
        dischargeDiff = round2(rawDelta + Number(firstTodayDischarge));
        isDischargeCompensated = true;
      } else {
        dischargeDiff = round2(rawDelta);
      }
    }
  }

  return {
    chargeDiff,
    dischargeDiff,
    isChargeReset,
    isDischargeReset,
    isChargeCompensated,
    isDischargeCompensated,
  };
}
