//! CPython 3.13's `list.sort(key=...)`. Keys are computed first, in order, so a failing
//! key raises before any comparison. Lists shorter than 64 are sorted with exactly
//! CPython's comparisons (`count_run`, then binary insertion), so incomparable keys
//! raise exactly when Python's would. Longer lists merge their runs with a plain stable
//! merge instead of galloping: the order is identical for any consistent comparison.

use super::PyResult;

const MAX_MINRUN: usize = 64;

/// Sort `items` stably by `key`, comparing keys with `lt` (Python's `<`).
pub fn sort_by_key<T, K>(
    items: Vec<T>,
    key: impl FnMut(&T) -> PyResult<K>,
    lt: impl Fn(&K, &K) -> PyResult<bool>,
) -> PyResult<Vec<T>> {
    let keys: Vec<K> = items.iter().map(key).collect::<PyResult<_>>()?;
    let mut pairs: Vec<(K, T)> = keys.into_iter().zip(items).collect();
    let less = |a: &(K, T), b: &(K, T)| lt(&a.0, &b.0);
    let n = pairs.len();
    if n >= 2 {
        let minrun = compute_minrun(n);
        let mut runs = Vec::new();
        let mut lo = 0;
        while lo < n {
            let remaining = n - lo;
            let mut run = count_run(&mut pairs[lo..], &less)?;
            if run < minrun {
                let force = remaining.min(minrun);
                binarysort(&mut pairs[lo..lo + force], run, &less)?;
                run = force;
            }
            runs.push(lo..lo + run);
            lo += run;
        }
        while runs.len() > 1 {
            let mut merged = Vec::with_capacity(runs.len().div_ceil(2));
            for pair in runs.chunks(2) {
                match pair {
                    [left, right] => {
                        merge(&mut pairs, left.start, left.end, right.end, &less)?;
                        merged.push(left.start..right.end);
                    }
                    [single] => merged.push(single.clone()),
                    _ => unreachable!("chunks(2) yields one or two runs"),
                }
            }
            runs = merged;
        }
    }
    Ok(pairs.into_iter().map(|(_, item)| item).collect())
}

/// `merge_compute_minrun`.
fn compute_minrun(mut n: usize) -> usize {
    let mut r = 0;
    while n >= MAX_MINRUN {
        r |= n & 1;
        n >>= 1;
    }
    n + r
}

/// `binarysort`: extend the sorted prefix `a[..ok]` to all of `a` by binary insertion.
fn binarysort<T>(a: &mut [T], ok: usize, lt: &impl Fn(&T, &T) -> PyResult<bool>) -> PyResult<()> {
    for ok in ok.max(1)..a.len() {
        let (mut l, mut r) = (0, ok);
        while l < r {
            let m = (l + r) >> 1;
            if lt(&a[ok], &a[m])? {
                r = m;
            } else {
                l = m + 1;
            }
        }
        a[l..=ok].rotate_right(1);
    }
    Ok(())
}

/// `count_run`: the length of the run at the start of `a`, made ascending in place. A
/// strictly descending run is reversed; equal elements inside it keep their order.
fn count_run<T>(a: &mut [T], lt: &impl Fn(&T, &T) -> PyResult<bool>) -> PyResult<usize> {
    let remaining = a.len();
    let mut n = 1;
    while n < remaining && !lt(&a[n], &a[n - 1])? {
        n += 1;
    }
    if n == remaining {
        return Ok(n);
    }
    if n > 1 {
        if lt(&a[0], &a[n - 1])? {
            return Ok(n);
        }
        a[..n].reverse();
    }
    n += 1;
    // The most recent `equal + 1` elements are all equal; reversing them now restores
    // their original order once the whole descending run is reversed.
    let mut equal = 0;
    let reverse_equal = |a: &mut [T], n: usize, equal: &mut usize| {
        if *equal > 0 {
            a[n - (*equal + 1)..n].reverse();
            *equal = 0;
        }
    };
    while n < remaining {
        if lt(&a[n], &a[n - 1])? {
            reverse_equal(a, n, &mut equal);
        } else if lt(&a[n - 1], &a[n])? {
            break;
        } else {
            equal += 1;
        }
        n += 1;
    }
    reverse_equal(a, n, &mut equal);
    a[..n].reverse();
    while n < remaining && !lt(&a[n], &a[n - 1])? {
        n += 1;
    }
    Ok(n)
}

/// Stably merge the adjacent sorted runs `a[lo..mid]` and `a[mid..hi]`.
fn merge<T>(a: &mut Vec<T>, lo: usize, mid: usize, hi: usize, lt: &impl Fn(&T, &T) -> PyResult<bool>) -> PyResult<()> {
    let right: Vec<T> = a.drain(mid..hi).collect();
    let left: Vec<T> = a.drain(lo..mid).collect();
    let mut out = Vec::with_capacity(hi - lo);
    let (mut left, mut right) = (left.into_iter().peekable(), right.into_iter().peekable());
    let result = loop {
        match (left.peek(), right.peek()) {
            (Some(l), Some(r)) => match lt(r, l) {
                Ok(true) => out.extend(right.next()),
                Ok(false) => out.extend(left.next()),
                Err(error) => break Err(error),
            },
            _ => break Ok(()),
        }
    };
    // Even on error every element is kept, as CPython keeps a permutation of the input.
    out.extend(left);
    out.extend(right);
    a.splice(lo..lo, out);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sort(values: &[i32]) -> Vec<i32> {
        sort_by_key(values.to_vec(), |v| Ok(*v), |a, b| Ok(a < b)).unwrap()
    }

    #[test]
    fn sorts_runs_and_reversed_runs_stably() {
        assert_eq!(sort(&[3, 2, 3, 4, 1]), [1, 2, 3, 3, 4]);
        assert_eq!(sort(&[5, 4, 4, 3, 3, 3, 1]), [1, 3, 3, 3, 4, 4, 5]);
        let long: Vec<i32> = (0..500).map(|i| (i * 7919) % 211).collect();
        let mut expected = long.clone();
        expected.sort();
        assert_eq!(sort(&long), expected);
        let pairs = sort_by_key(vec![(1, 'a'), (0, 'b'), (1, 'c'), (0, 'd')], |p| Ok(p.0), |a, b| Ok(a < b)).unwrap();
        assert_eq!(pairs, [(0, 'b'), (0, 'd'), (1, 'a'), (1, 'c')]);
    }
}
