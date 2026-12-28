package autosave

import (
	"regexp"
	"strconv"
	"strings"
	"time"
)

type CountRule struct {
	Mode     string  `json:"mode"`
	WeekDay  int     `json:"weekDay"`
	WeekTime string  `json:"weekTime"`
	Hours    float64 `json:"hours"`
}
type GroupSchedule struct {
	Enabled  bool      `json:"enabled"`
	Label    string    `json:"label"`
	Days     []int     `json:"days"`
	Start    string    `json:"start"`
	End      string    `json:"end"`
	Template string    `json:"template"`
	Count    CountRule `json:"count"`
}
type NamingPreferences struct {
	IncludeRun    bool            `json:"includeRun"`
	Count         CountRule       `json:"count"`
	Schedules     []GroupSchedule `json:"schedules"`
	IncludeDate   bool            `json:"includeDate"`
	IncludeTime   bool            `json:"includeTime"`
	CustomEnabled bool            `json:"customEnabled"`
	ApplyEveryDay bool            `json:"applyEveryDay"`
	Template      string          `json:"template"`
	Labels        []string        `json:"labels"`
}
type scheduleMatch struct {
	index      int
	group      GroupSchedule
	start, end time.Time
}

var clockRE = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
var tokens = regexp.MustCompile(`\{(encounter|label|weekday|run|date|time)\}`)

func validTemplate(s string) bool {
	return strings.TrimSpace(s) != "" && !strings.ContainsAny(tokens.ReplaceAllString(s, ""), "{}")
}
func atClock(d time.Time, clock string, offset int) time.Time {
	if !clockRE.MatchString(clock) {
		clock = "00:00"
	}
	h, _ := strconv.Atoi(clock[:2])
	m, _ := strconv.Atoi(clock[3:])
	return time.Date(d.Year(), d.Month(), d.Day()+offset, h, m, 0, 0, d.Location())
}
func (p NamingPreferences) match(d time.Time) *scheduleMatch {
	for i, g := range p.Schedules {
		if !g.Enabled || strings.TrimSpace(g.Label) == "" || !clockRE.MatchString(g.Start) || !clockRE.MatchString(g.End) || !validTemplate(g.Template) {
			continue
		}
		for _, off := range []int{0, -1} {
			start := atClock(d, g.Start, off)
			endOff := off
			if g.End <= g.Start {
				endOff++
			}
			end := atClock(d, g.End, endOff)
			for _, day := range g.Days {
				if int(start.Weekday()) == day && !d.Before(start) && d.Before(end) {
					return &scheduleMatch{i, g, start, end}
				}
			}
		}
	}
	return nil
}
func (p NamingPreferences) template(d time.Time, m *scheduleMatch) (string, string) {
	if m != nil {
		return m.group.Template, strings.TrimSpace(m.group.Label)
	}
	label := ""
	if i := int(d.Weekday()); i < len(p.Labels) {
		label = strings.TrimSpace(p.Labels[i])
	}
	if p.CustomEnabled && (p.ApplyEveryDay || label != "") && validTemplate(p.Template) {
		return p.Template, label
	}
	return "", label
}
func (p NamingPreferences) NeedsRun(d time.Time) bool {
	t, _ := p.template(d, p.match(d))
	if t != "" {
		return strings.Contains(t, "{run}")
	}
	return p.IncludeRun
}
func bounds(d time.Time, r CountRule, m *scheduleMatch) (time.Time, time.Time) {
	switch r.Mode {
	case "scheduled":
		if m != nil {
			return m.start, m.end
		}
	case "weekly":
		delta := (int(d.Weekday()) - r.WeekDay + 7) % 7
		start := atClock(d, r.WeekTime, -delta)
		if start.After(d) {
			start = start.AddDate(0, 0, -7)
		}
		return start, start.AddDate(0, 0, 7)
	case "rolling":
		h := r.Hours
		if h < 1 {
			h = 12
		}
		if h > 168 {
			h = 168
		}
		return d.Add(-time.Duration(h * float64(time.Hour))), d.Add(time.Millisecond)
	}
	return atClock(d, "00:00", 0), atClock(d, "00:00", 1)
}
func (p NamingPreferences) Format(base string, d time.Time, history []time.Time) string {
	m := p.match(d)
	template, label := p.template(d, m)
	rule := p.Count
	if m != nil {
		rule = m.group.Count
	}
	start, end := bounds(d, rule, m)
	run := 1
	for _, s := range history {
		if s.Before(start) || !s.Before(end) {
			continue
		}
		if m != nil {
			other := p.match(s)
			if other == nil || other.index != m.index {
				continue
			}
		}
		run++
	}
	r := strconv.Itoa(run)
	date := d.Format("01/02/06")
	clock := strings.ToLower(d.Format("3:04PM"))
	clock = strings.TrimSuffix(clock, "m")
	if template != "" {
		v := map[string]string{"{encounter}": base, "{label}": label, "{weekday}": d.Weekday().String(), "{run}": r, "{date}": date, "{time}": clock}
		if name := strings.Join(strings.Fields(tokens.ReplaceAllStringFunc(template, func(s string) string { return v[s] })), " "); name != "" {
			return name
		}
	}
	if p.IncludeRun {
		base += " " + r
	}
	var suffix []string
	if p.IncludeTime {
		suffix = append(suffix, clock)
	}
	if p.IncludeDate {
		suffix = append(suffix, date)
	}
	if len(suffix) > 0 {
		base += " @ " + strings.Join(suffix, " ")
	}
	return base
}
