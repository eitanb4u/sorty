//! Timed cleans.
//!
//! A background thread wakes up every few seconds, works out which schedules
//! are due, and runs them with the same engine as manual cleans. Name clashes
//! are always auto-renamed (nobody is there to ask).
//!
//! "Due" means: the most recent planned time has passed and the schedule
//! hasn't run since then. That also gives catch-up for free: if the PC was off
//! at 10 PM, the clean runs once when Sorty starts again (if catch-up is on).

use chrono::{
    DateTime, Datelike, Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Timelike,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Repeat {
    /// Every day at hour:minute.
    Daily,
    /// On the chosen weekdays at hour:minute.
    Weekly,
    /// Every hour at :minute.
    Hourly,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    pub id: String,
    pub folder: String,
    pub repeat: Repeat,
    /// Weekdays for `Weekly`: 0 = Monday … 6 = Sunday.
    #[serde(default)]
    pub days: Vec<u8>,
    pub hour: u8,
    pub minute: u8,
    pub enabled: bool,
    /// Run a missed clean when the PC is back on.
    pub catch_up: bool,
    /// Only times after this moment count (ms). Reset whenever the schedule is
    /// created, edited or switched on, so an edit never fires a clean at once.
    pub active_since: u64,
}

/// What happened last time a schedule ran.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleState {
    pub last_run: Option<u64>,
    pub last_ok: bool,
    pub last_result: String,
}

/// How late a clean may start when catch-up is off.
const ON_TIME_WINDOW_MIN: i64 = 5;

fn at(date: NaiveDate, hour: u8, minute: u8) -> NaiveDateTime {
    date.and_time(NaiveTime::from_hms_opt(hour.min(23) as u32, minute.min(59) as u32, 0).unwrap())
}

fn weekday_index(d: NaiveDate) -> u8 {
    d.weekday().num_days_from_monday() as u8
}

/// The latest planned time at or before `now`.
pub fn prev_occurrence(s: &Schedule, now: NaiveDateTime) -> Option<NaiveDateTime> {
    match s.repeat {
        Repeat::Hourly => {
            let t = now
                .date()
                .and_hms_opt(now.hour(), s.minute.min(59) as u32, 0)?;
            Some(if t > now { t - Duration::hours(1) } else { t })
        }
        Repeat::Daily | Repeat::Weekly => (0..8).find_map(|back| {
            let date = now.date() - Duration::days(back);
            let ok_day = s.repeat == Repeat::Daily || s.days.contains(&weekday_index(date));
            let t = at(date, s.hour, s.minute);
            (ok_day && t <= now).then_some(t)
        }),
    }
}

/// The next planned time strictly after `now`.
pub fn next_occurrence(s: &Schedule, now: NaiveDateTime) -> Option<NaiveDateTime> {
    match s.repeat {
        Repeat::Hourly => {
            let t = now
                .date()
                .and_hms_opt(now.hour(), s.minute.min(59) as u32, 0)?;
            Some(if t > now { t } else { t + Duration::hours(1) })
        }
        Repeat::Daily | Repeat::Weekly => (0..8).find_map(|ahead| {
            let date = now.date() + Duration::days(ahead);
            let ok_day = s.repeat == Repeat::Daily || s.days.contains(&weekday_index(date));
            let t = at(date, s.hour, s.minute);
            (ok_day && t > now).then_some(t)
        }),
    }
}

pub fn local_ms(t: NaiveDateTime) -> Option<u64> {
    Local
        .from_local_datetime(&t)
        .earliest()
        .map(|d| d.timestamp_millis().max(0) as u64)
}

pub fn naive_from_ms(ms: u64) -> NaiveDateTime {
    Local
        .timestamp_millis_opt(ms as i64)
        .single()
        .map(|d: DateTime<Local>| d.naive_local())
        .unwrap_or_default()
}

/// Should this schedule run now?
pub fn is_due(s: &Schedule, state: Option<&ScheduleState>, now: NaiveDateTime) -> bool {
    if !s.enabled || (s.repeat == Repeat::Weekly && s.days.is_empty()) {
        return false;
    }
    let Some(prev) = prev_occurrence(s, now) else {
        return false;
    };
    if prev < naive_from_ms(s.active_since) {
        return false;
    }
    if let Some(last) = state.and_then(|st| st.last_run) {
        if naive_from_ms(last) >= prev {
            return false;
        }
    }
    s.catch_up || now - prev <= Duration::minutes(ON_TIME_WINDOW_MIN)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    fn sched(repeat: Repeat, days: &[u8], hour: u8, minute: u8) -> Schedule {
        Schedule {
            id: "s".into(),
            folder: "x".into(),
            repeat,
            days: days.to_vec(),
            hour,
            minute,
            enabled: true,
            catch_up: true,
            active_since: local_ms(dt("2026-01-01 00:00")).unwrap(),
        }
    }

    fn ran_at(s: &str) -> ScheduleState {
        ScheduleState {
            last_run: local_ms(dt(s)),
            last_ok: true,
            last_result: String::new(),
        }
    }

    #[test]
    fn daily_at_10pm() {
        let s = sched(Repeat::Daily, &[], 22, 0);
        assert_eq!(
            prev_occurrence(&s, dt("2026-12-10 21:59")),
            Some(dt("2026-12-09 22:00"))
        );
        assert_eq!(
            prev_occurrence(&s, dt("2026-12-10 22:00")),
            Some(dt("2026-12-10 22:00"))
        );
        assert_eq!(
            next_occurrence(&s, dt("2026-12-10 22:00")),
            Some(dt("2026-12-11 22:00"))
        );
        // Ran yesterday at 22:00: not due before 22:00 today, due right after.
        let st = ran_at("2026-12-09 22:00");
        assert!(!is_due(&s, Some(&st), dt("2026-12-10 21:59")));
        assert!(is_due(&s, Some(&st), dt("2026-12-10 22:00")));
        // Already ran today: not due again.
        assert!(!is_due(
            &s,
            Some(&ran_at("2026-12-10 22:00")),
            dt("2026-12-10 23:30")
        ));
    }

    #[test]
    fn weekly_on_chosen_days() {
        // 2026-12-10 is a Thursday (index 3). Mondays and Fridays at 9:30.
        let s = sched(Repeat::Weekly, &[0, 4], 9, 30);
        assert_eq!(
            next_occurrence(&s, dt("2026-12-10 12:00")),
            Some(dt("2026-12-11 09:30"))
        );
        assert_eq!(
            prev_occurrence(&s, dt("2026-12-10 12:00")),
            Some(dt("2026-12-07 09:30"))
        );
        let none = sched(Repeat::Weekly, &[], 9, 30);
        assert!(!is_due(&none, None, dt("2026-12-10 12:00")));
    }

    #[test]
    fn hourly_at_quarter_past() {
        let s = sched(Repeat::Hourly, &[], 0, 15);
        assert_eq!(
            prev_occurrence(&s, dt("2026-12-10 10:10")),
            Some(dt("2026-12-10 09:15"))
        );
        assert_eq!(
            next_occurrence(&s, dt("2026-12-10 10:10")),
            Some(dt("2026-12-10 10:15"))
        );
        assert_eq!(
            next_occurrence(&s, dt("2026-12-10 23:20")),
            Some(dt("2026-12-11 00:15"))
        );
    }

    #[test]
    fn catch_up_runs_once_after_pc_was_off() {
        let mut s = sched(Repeat::Daily, &[], 22, 0);
        let st = ran_at("2026-12-08 22:00");
        // PC was off on the 9th and 10th at 22:00; back on the 11th at 08:00.
        assert!(is_due(&s, Some(&st), dt("2026-12-11 08:00")));
        // After that run, not again until 22:00.
        assert!(!is_due(
            &s,
            Some(&ran_at("2026-12-11 08:00")),
            dt("2026-12-11 12:00")
        ));
        // Without catch-up, a missed clean is skipped…
        s.catch_up = false;
        assert!(!is_due(&s, Some(&st), dt("2026-12-11 08:00")));
        // …but a clean a few minutes late still runs.
        assert!(is_due(&s, Some(&st), dt("2026-12-10 22:03")));
    }

    #[test]
    fn new_or_edited_schedule_waits_for_its_next_time() {
        let mut s = sched(Repeat::Daily, &[], 22, 0);
        s.active_since = local_ms(dt("2026-12-10 22:30")).unwrap();
        assert!(!is_due(&s, None, dt("2026-12-10 23:00")));
        assert!(is_due(&s, None, dt("2026-12-11 22:00")));
        s.enabled = false;
        assert!(!is_due(&s, None, dt("2026-12-11 22:00")));
    }
}
