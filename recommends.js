/* Holistique Recommends
   Renders data/recommends.json into a section. Titles are shown as Linktree
   wrote them. An item is hidden only when a date can be read reliably from
   its title and that date is before today in London. Anything we cannot date
   stays visible, because Linktree already drops events that have finished. */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.HolistiqueRecommends = api;
})(typeof window !== 'undefined' ? window : null, function () {
    var MONTHS = {
        jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
        apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
        aug: 8, august: 8, sep: 9, sept: 9, september: 9,
        oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
    };
    var WEEKDAYS = {
        sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
        wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
        fri: 5, friday: 5, sat: 6, saturday: 6
    };
    var MONTH_RE = 'january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec';
    var WEEKDAY_RE = 'sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat';

    function pad(n) {
        return (n < 10 ? '0' : '') + n;
    }

    function londonToday(now) {
        var parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/London',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(now || new Date());
        var y, m, d;
        parts.forEach(function (part) {
            if (part.type === 'year') y = part.value;
            else if (part.type === 'month') m = part.value;
            else if (part.type === 'day') d = part.value;
        });
        return y + '-' + m + '-' + d;
    }

    function isRealDate(year, month, day) {
        var dt = new Date(Date.UTC(year, month - 1, day));
        return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
    }

    function weekdayOf(iso) {
        return new Date(iso + 'T12:00:00Z').getUTCDay();
    }

    function daysFrom(iso, today) {
        var a = Date.parse(iso + 'T00:00:00Z');
        var b = Date.parse(today + 'T00:00:00Z');
        return Math.round((a - b) / 86400000);
    }

    function toIso(year, month, day) {
        return year + '-' + pad(month) + '-' + pad(day);
    }

    /* No year in the title: use the calendar year that puts the day closest to today. */
    function nearestIso(month, day, today) {
        var year = parseInt(today.slice(0, 4), 10);
        var best = null;
        var bestAbs = Infinity;
        for (var y = year - 1; y <= year + 1; y++) {
            if (!isRealDate(y, month, day)) continue;
            var iso = toIso(y, month, day);
            var dist = Math.abs(daysFrom(iso, today));
            if (dist < bestAbs) {
                bestAbs = dist;
                best = iso;
            }
        }
        return best;
    }

    /* Latest reliable end date in the title, or null when nothing is reliable. */
    function endDateFromTitle(title, today) {
        if (!title || !today) return null;
        var re = new RegExp(
            '(?:\\b(' + WEEKDAY_RE + ')\\b\\s+)?' +
            '(\\d{1,2})' +
            '(?:\\s*(?:&|and)\\s*(\\d{1,2}))?' +
            '\\s+(' + MONTH_RE + ')\\b' +
            '(?:\\s+(\\d{4}))?',
            'gi'
        );
        var dates = [];
        var match;
        while ((match = re.exec(title))) {
            var weekdayWord = match[1] ? match[1].toLowerCase() : null;
            var day1 = parseInt(match[2], 10);
            var day2 = match[3] ? parseInt(match[3], 10) : null;
            var month = MONTHS[match[4].toLowerCase()];
            var year = match[5] ? parseInt(match[5], 10) : null;
            if (!month || day1 < 1 || day1 > 31) continue;
            var days = [day1];
            if (day2 !== null) {
                if (day2 < 1 || day2 > 31) continue;
                days.push(day2);
            }
            for (var i = 0; i < days.length; i++) {
                var iso = null;
                if (year) {
                    if (isRealDate(year, month, days[i])) iso = toIso(year, month, days[i]);
                } else {
                    iso = nearestIso(month, days[i], today);
                }
                if (!iso) continue;
                if (i === 0 && weekdayWord && WEEKDAYS[weekdayWord] !== weekdayOf(iso)) continue;
                dates.push(iso);
            }
        }
        if (!dates.length) return null;
        dates.sort();
        return dates[dates.length - 1];
    }

    function isPast(title, today) {
        var end = endDateFromTitle(title, today);
        if (!end) return false;
        return end < today;
    }

    function mount(options) {
        var section = document.getElementById(options.sectionId);
        var list = document.getElementById(options.listId);
        if (!section || !list) return;
        var url = options.url || 'data/recommends.json';
        fetch(url)
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (data) {
                var items = Array.isArray(data) ? data : (data && Array.isArray(data.items) ? data.items : []);
                var today = londonToday(new Date());
                var visible = items.filter(function (item) {
                    if (!item || typeof item.title !== 'string' || typeof item.url !== 'string') return false;
                    if (!/^https?:\/\//i.test(item.url)) return false;
                    return !isPast(item.title, today);
                });
                list.textContent = '';
                if (!visible.length) {
                    section.hidden = true;
                    return;
                }
                visible.forEach(function (item) {
                    var li = document.createElement('li');
                    li.className = 'recommends__item';
                    var a = document.createElement('a');
                    a.href = item.url;
                    a.target = '_blank';
                    a.rel = 'noopener';
                    var title = document.createElement('span');
                    title.className = 'recommends__title';
                    title.textContent = item.title;
                    var go = document.createElement('span');
                    go.className = 'recommends__go';
                    go.setAttribute('aria-hidden', 'true');
                    go.textContent = 'View \u2192';
                    a.appendChild(title);
                    a.appendChild(go);
                    li.appendChild(a);
                    list.appendChild(li);
                });
                section.hidden = false;
                if (typeof options.onReady === 'function') options.onReady();
            })
            .catch(function () {
                section.hidden = true;
            });
    }

    return {
        mount: mount,
        endDateFromTitle: endDateFromTitle,
        isPast: isPast,
        londonToday: londonToday
    };
});
