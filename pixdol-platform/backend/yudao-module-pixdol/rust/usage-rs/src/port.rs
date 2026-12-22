#![forbid(unsafe_code)]

use std::collections::HashSet;
const DAY: i64 = 86_400_000;

/// Keep the Java wire layout. For an ordered calendar, search only the days
/// touched by each interval. The public binding also accepts arbitrary day arrays.
fn affected(days: &[i64], sorted: bool, from: i64, through: i64) -> std::ops::Range<usize> {
    if !sorted {
        return 0..days.len();
    }
    let first = days.partition_point(|&d| d + DAY <= from);
    let after = days.partition_point(|&d| d <= through);
    first..after
}

pub fn aggregate(
    days: Vec<i64>,
    devices: Vec<i64>,
    sessions: Vec<i64>,
) -> Result<Vec<i64>, String> {
    let count = devices.len() / 3;
    let offset = days.len() * 4;
    let mut result = vec![0_i64; offset + count * 2];
    let sorted = days.is_sorted() && days.last().is_none_or(|&d| d <= i64::MAX - DAY);
    let mut seen = HashSet::new();

    for device in devices.as_chunks::<3>().0 {
        let (bound, revoked, capacity) = (device[0], device[1], device[2]);
        for i in affected(&days, sorted, bound, revoked) {
            let day = days[i];
            if bound < day.wrapping_add(DAY) && revoked > day {
                result[4 * i] += 1;
                let slot = &mut result[4 * i + 1];
                *slot = slot.wrapping_add(capacity);
            }
        }
    }

    for session in sessions.as_chunks::<3>().0 {
        let Ok(id) = usize::try_from(session[0]) else {
            continue;
        };
        if id >= count {
            continue;
        }
        let (start, end) = (session[1], session[2]);
        for i in affected(&days, sorted, start, end) {
            let day = days[i];
            let next = day.wrapping_add(DAY);
            let from = day.max(start);
            let until = next.min(end);
            if until < from || from >= next || (until == day && start < day) {
                continue;
            }
            let elapsed = until.wrapping_sub(from);
            if seen.insert((i, id)) {
                result[4 * i + 2] += 1;
            }
            let daily = &mut result[4 * i + 3];
            *daily = daily.wrapping_add(elapsed);
            let total = &mut result[offset + 2 * id];
            *total = total.wrapping_add(elapsed);
            result[offset + 2 * id + 1] += 1;
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn midnight_and_repeated_visits() {
        let values = aggregate(
            vec![0, DAY],
            vec![0, DAY * 2, 500],
            vec![0, DAY - 10, DAY, 0, DAY, DAY, 0, DAY + 20, DAY + 30],
        );
        assert_eq!(values, Ok(vec![1, 500, 1, 10, 1, 500, 1, 10, 20, 3]));
    }

    #[test]
    fn revoked_devices_and_unsorted_days() {
        let values = aggregate(vec![DAY, 0], vec![0, DAY, 400], vec![0, DAY - 5, DAY + 3]);
        assert_eq!(values, Ok(vec![0, 0, 1, 3, 1, 400, 1, 5, 8, 2]));
    }

    #[test]
    fn inactive_and_partial_inputs() {
        let values = aggregate(vec![0], vec![DAY, DAY + 1, 400], vec![-1, 0, 1, 0]);
        assert_eq!(values, Ok(vec![0, 0, 0, 0, 0, 0]));
    }
}
