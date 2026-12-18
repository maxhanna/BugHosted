import { Component, OnDestroy, OnInit } from '@angular/core';
import { ChildComponent } from '../child.component';
import { WeatherService } from '../../services/weather.service';
import { WeatherResponse } from '../../services/datacontracts/weather/weather-response';

/** The pressure the barometer popup was opened on, with its day's readings. */
/** One forecast word printed round the barometer's dial. */
export interface BarometerBand {
  word: string;
  label: string;
  from: number;
  to: number;
  /** The SVG gradient that paints the band's arc. */
  paint: string;
  /** The colour the word itself is written in. */
  ink: string;
  /** Where the word sits along the dial's arc, as a percent of its sweep. */
  offset: number;
}
export interface BarometerReading {
  title: string;
  time: string;
  mb: number | null;
  inHg: number | null;
  category: string;
  trend: string;
  trendChange: number;
  low: number | null;
  high: number | null;
  hours: { time: string; mb: number }[];
}
@Component({
  selector: 'app-weather',
  templateUrl: './weather.component.html',
  styleUrl: './weather.component.css',
  standalone: false
})
export class WeatherComponent extends ChildComponent implements OnInit, OnDestroy {
  weather: WeatherResponse = new WeatherResponse();
  collapsedDays: string[] = [];
  city?: string = undefined;
  country?: string = undefined;
  location?: string = undefined;
  activeTab: 'now' | 'plus6' | 'plus12' = 'now';
  /** True while the barometer popup is open. */
  barometerOpen = false;
  /** What the popup shows: the reading that was clicked. */
  barometerReading: BarometerReading | null = null;
  /** The dial covers the range a sea-level barometer lives in. */
  readonly barometerMin = 960;
  readonly barometerMax = 1060;
  readonly barometerTicks = this.buildBarometerTicks();
  readonly barometerFineTicks = this.buildBarometerFineTicks();
  readonly barometerLabels = this.buildBarometerLabels();
  readonly barometerInchLabels = this.buildBarometerInchLabels();
  readonly barometerBands = this.buildBarometerBands();
  /** The arc the forecast words are written along. */
  readonly barometerWordsPath = this.barometerArc(this.barometerMin, this.barometerMax, 104.5);
  private tabInterval: any;
  private userInteracted = false;
  constructor(private weatherService: WeatherService) { super(); }
  ngOnInit() {
    this.getForecasts();
    this.getLocation();
    this.startTabRotation();
  }
  ngOnDestroy() {
    this.stopTabRotation();
  }
  async getLocation() {
    try {
      const res = await this.weatherService.getWeatherLocation(this.parentRef?.user?.id ?? 0);
      if (res && res.city) {
        this.city = res.city;
        this.country = res.country;
      }
      if (res && res.location) {
        this.location = res.location;
      }
    } catch { }
  }
  async getForecasts() {
    this.startLoading();
    const res = await this.weatherService.getWeather(this.parentRef?.user?.id ?? 0);
    if (res) {
      this.weather = res;
      this.collapsedDays = res.forecast.forecastday.map((day: { date: any; }) => day.date);
      this.weather.forecast.forecastday.forEach(fDay => {
        fDay.hour.forEach(hour => {
          hour.feelslike_c = this.calculateFeelsLikeC(hour.temp_c, hour.wind_kph, hour.humidity);
          hour.feelslike_f = this.calculateFeelsLikeF(hour.temp_f, hour.wind_mph, hour.humidity);
        });
      });
      this.weather.current.feelslike_c = this.calculateFeelsLikeC(this.weather.current.temp_c, this.weather.current.wind_kph, this.weather.current.humidity);
      this.weather.current.feelslike_f = this.calculateFeelsLikeF(this.weather.current.temp_f, this.weather.current.wind_mph, this.weather.current.humidity);
    }
    this.stopLoading();
  }
  calculateFeelsLikeC(temp_c: number, wind_kph: number, humidity: number) {
    const Ta = temp_c;
    const WS = wind_kph;
    const E = (humidity / 100) * (6.105 * Math.exp((17.27 * Ta) / (237.7 + Ta)));
    return parseInt((Ta + 0.33 * E - 0.7 * WS - 4).toFixed(2));
  }
  calculateFeelsLikeF(temp_f: number, wind_mph: number, humidity: number): number {
    const Ta_C = (temp_f - 32) * (5 / 9);
    const WS = wind_mph;
    const E = (humidity / 100) * (6.105 * Math.exp((17.27 * Ta_C) / (237.7 + Ta_C)));
    const feelsLikeF = (Ta_C + 0.33 * E - 0.7 * WS - 4) * (9 / 5) + 32;
    return parseInt(feelsLikeF.toFixed(2));
  }
  calculateAverage(hours: any[], property: string): string | number {
    if (hours.length === 0) return 0;
    let sum: number | string = 0;
    let countNumeric = 0;
    let countText = 0;
    let textMap: { [key: string]: number } = {};
    for (let hour of hours) {
      let value = hour[property];
      if (property == "conditionIcon") {
        value = hour["condition"].icon;
      }
      else if (property == "conditionText") {
        value = hour["condition"].text;
      }
      if (typeof value === 'number') {
        sum += value;
        countNumeric++;
      } else if (typeof value === 'string') {
        if (!textMap[value]) {
          textMap[value] = 1;
        } else {
          textMap[value]++;
        }
        countText++;
      }
    }
    let numericAverage: number | string = countNumeric > 0 ? sum / countNumeric : 0;
    let maxTextCount = 0;
    let mostFrequentText: string | undefined = '';
    for (let text in textMap) {
      if (textMap[text] > maxTextCount) {
        maxTextCount = textMap[text];
        mostFrequentText = text;
      }
    }
    if (countText > 0 && maxTextCount === countText) {
      return 'Mixed';
    }
    if (mostFrequentText) {
      return mostFrequentText;
    }
    return numericAverage.toFixed(0);
  }
  toggleDay(date: string) {
    const index = this.collapsedDays.indexOf(date);
    if (index === -1) {
      this.collapsedDays.push(date);
    } else {
      this.collapsedDays.splice(index, 1);
    }
  }
  isCollapsed(date: string) {
    return this.collapsedDays.includes(date);
  }
  isCurrentHour(time: string, date: string): boolean {
    const currentTime = new Date();
    const hour = currentTime.getHours();
    const timeParts = time.split(' ');
    const hourPart = parseInt(timeParts[1].split(':')[0]);
    const forecastDate = new Date(date);
    const sameDate = 
      forecastDate.getDate() === currentTime.getDate() &&
      forecastDate.getMonth() === currentTime.getMonth() &&
      forecastDate.getFullYear() === currentTime.getFullYear();
    return ((hourPart === hour) && sameDate);
  }
  createUpdateUserComponent() {
    this.parentRef?.createComponent('UpdateUserSettings', {
      showOnlyWeatherLocation: true,
      showOnlySelectableMenuItems: false,
      areSelectableMenuItemsExplained: false,
      inputtedParentRef: this.parentRef,
      previousComponent: "Weather"
    });
  }
  isCountryAmerica(country: string) {
    return country.toLowerCase().includes("united states") || country.toLowerCase().includes("america") || country.toLowerCase().includes("usa");
  }
  getFutureHours(hoursAhead: number): any[] {
    if (!this.weather?.forecast) return [];
    const now = new Date();
    const targetTime = new Date(now.getTime() + hoursAhead * 60 * 60 * 1000);
    const targetHour = targetTime.getHours();
    const forecastDay = this.weather.forecast.forecastday.find(day => {
      const forecastDate = new Date(day.date);
      return forecastDate.getDate() === targetTime.getDate() &&
        forecastDate.getMonth() === targetTime.getMonth() &&
        forecastDate.getFullYear() === targetTime.getFullYear();
    });
    if (!forecastDay) return [];
    const hour = forecastDay.hour.find(hour => {
      const hourTime = new Date(hour.time);
      return hourTime.getHours() === targetHour;
    });
    return hour ? [hour] : []; 
  }
  getTargetHour(hoursAhead: number) {
    const now = new Date();
    const targetTime = new Date(now.getTime() + hoursAhead * 60 * 60 * 1000);
    const targetHour = targetTime.getHours();
    return targetHour;
  }
  startTabRotation() {
    this.tabInterval = setInterval(() => {
      if (!this.userInteracted) {
        this.rotateToNextTab();
      }
    }, 5000); 
  }
  stopTabRotation() {
    if (this.tabInterval) {
      clearInterval(this.tabInterval);
    }
  }
  rotateToNextTab() {
    switch (this.activeTab) {
      case 'now':
        this.activeTab = 'plus6';
        break;
      case 'plus6':
        this.activeTab = 'plus12';
        break;
      case 'plus12':
        this.activeTab = 'now';
        break;
    }
  }
  onTabClick(tab: 'now' | 'plus6' | 'plus12') {
    this.userInteracted = true;
    this.activeTab = tab;
    this.stopTabRotation();
  }
  /** The reading on the current conditions, with today's hours behind it. */
  openCurrentBarometer() {
    const today = this.weather.forecast?.forecastday?.[0];
    this.showBarometer(today?.hour ?? [], this.weather.current.pressure_mb ?? null, 'Now', today?.date ?? '');
  }
  openHourBarometer(day: any, hour: any, event?: Event) {
    event?.stopPropagation();
    this.showBarometer(day?.hour ?? [], hour?.pressure_mb ?? null,
      hour?.time?.split(' ')[1] ?? 'Hour', hour?.time ?? '');
  }
  openDayBarometer(day: any, event?: Event) {
    event?.stopPropagation();
    const average = Number(this.calculateAverage(day?.hour ?? [], 'pressure_mb'));
    this.showBarometer(day?.hour ?? [], isFinite(average) && average > 0 ? average : null,
      'Daily average', day?.date ?? '');
  }
  closeBarometer() {
    this.barometerOpen = false;
  }
  /** Fills the popup, then opens it. */
  private showBarometer(hours: any[], mb: number | null, title: string, time: string) {
    const hourly = (hours ?? [])
      .map((hour: any) => ({
        time: String(hour?.time ?? '').split(' ')[1] ?? '',
        mb: Number(hour?.pressure_mb),
      }))
      .filter((hour: { time: string; mb: number }) => isFinite(hour.mb) && hour.mb > 0);
    const values = hourly.map((hour: { time: string; mb: number }) => hour.mb);
    const trend = this.pressureTrend(hourly, mb, time);
    this.barometerReading = {
      title,
      time,
      mb,
      inHg: mb == null ? null : mb * 0.02953,
      category: mb == null ? 'Unknown'
        : mb < 995 ? 'Low — unsettled'
          : mb > 1030 ? 'High — settled' : 'Normal',
      trend: trend.label,
      trendChange: trend.change,
      low: values.length ? Math.min(...values) : mb,
      high: values.length ? Math.max(...values) : mb,
      hours: hourly,
    };
    this.barometerOpen = true;
  }
  /**
   * Falling, steady or rising, read over three hours: a real barometer's trend
   * is the change across the last few hours, not the tick itself.
   */
  private pressureTrend(hourly: { time: string; mb: number }[], mb: number | null, time: string): { label: string; change: number } {
    if (mb == null || hourly.length === 0) return { label: 'Unknown', change: 0 };
    const index = time ? hourly.findIndex((hour) => hour.time === time) : hourly.length - 1;
    // A day's average has no hour of its own: it is read against the day's start.
    const from = index < 0 ? hourly[0] : hourly[Math.max(0, index - 3)];
    const change = mb - from.mb;
    return {
      label: change <= -1 ? 'Falling' : change >= 1 ? 'Rising' : 'Steady',
      change,
    };
  }
  /** Where a reading sits on the dial, in degrees from the top. */
  private barometerAngle(value: number): number {
    const share = Math.min(1, Math.max(0,
      (value - this.barometerMin) / (this.barometerMax - this.barometerMin)));
    return -120 + share * 240;
  }
  private barometerPoint(value: number, radius: number) {
    const turn = (this.barometerAngle(value) * Math.PI) / 180;
    return { x: 120 + Math.sin(turn) * radius, y: 120 - Math.cos(turn) * radius };
  }
  /** Every five millibars: the longer marks around the bands. */
  private buildBarometerTicks() {
    const ticks: { mb: number; major: boolean; x1: number; y1: number; x2: number; y2: number }[] = [];
    for (let mb = this.barometerMin; mb <= this.barometerMax; mb += 5) {
      const major = mb % 20 === 0;
      const inner = this.barometerPoint(mb, major ? 89 : 92);
      const outer = this.barometerPoint(mb, major ? 100 : 97);
      ticks.push({ mb, major, x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y });
    }
    return ticks;
  }
  /** The fine one-millibar marks that fill the space between the five-millibar ticks. */
  private buildBarometerFineTicks() {
    const ticks: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (let mb = this.barometerMin; mb <= this.barometerMax; mb += 1) {
      if (mb % 5 === 0) continue;
      const inner = this.barometerPoint(mb, 92.5);
      const outer = this.barometerPoint(mb, 94.5);
      ticks.push({ x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y });
    }
    return ticks;
  }
  /** The whole-millibar numbers around the dial: 960, 980, 1000 and so on. */
  private buildBarometerLabels() {
    const labels: { text: string; x: number; y: number }[] = [];
    for (let mb = this.barometerMin; mb <= this.barometerMax; mb += 20) {
      const point = this.barometerPoint(mb, 67);
      labels.push({ text: String(mb), x: point.x, y: point.y + 2 });
    }
    return labels;
  }
  /** The inches-of-mercury scale, every half inch, inside the millibar numbers. */
  private buildBarometerInchLabels() {
    const labels: { text: string; x: number; y: number }[] = [];
    for (let halfInch = 58; halfInch <= 62; halfInch += 1) {
      const inHg = halfInch / 2;
      const mb = inHg / 0.02953;
      if (mb < this.barometerMin || mb > this.barometerMax) continue;
      const point = this.barometerPoint(mb, 56);
      labels.push({ text: inHg.toFixed(1), x: point.x, y: point.y + 1.5 });
    }
    return labels;
  }
  /**
   * The forecast words a weather barometer prints around its face, each over
   * the pressure span it speaks for, with its own colour from the cold stormy
   * end to the warm dry end.
   */
  private buildBarometerBands(): BarometerBand[] {
    const bands: Array<{ word: string; label: string; from: number; to: number; paint: string; ink: string }> = [
      { word: 'STORMY', label: 'Stormy', from: 960, to: 982, paint: 'barometerBandStormy', ink: '#c9b8ff' },
      { word: 'RAIN', label: 'Rain', from: 982, to: 999, paint: 'barometerBandRain', ink: '#9cd2ff' },
      { word: 'CHANGE', label: 'Change', from: 999, to: 1016, paint: 'barometerBandChange', ink: '#9ff0c0' },
      { word: 'FAIR', label: 'Fair', from: 1016, to: 1033, paint: 'barometerBandFair', ink: '#ffe39a' },
      { word: 'DRY', label: 'Very dry', from: 1033, to: 1060, paint: 'barometerBandDry', ink: '#ffc08f' },
    ];
    return bands.map((band) => ({
      ...band,
      offset: ((this.barometerAngle((band.from + band.to) / 2) + 120) / 240) * 100,
    }));
  }
  /** The forecast word the reading belongs to, with its pressure span. */
  get barometerOutlookText(): string {
    const mb = this.barometerReading?.mb;
    if (mb == null) return '—';
    const band = this.barometerBands.find((entry) => mb >= entry.from && mb < entry.to)
      ?? (mb < this.barometerMin ? this.barometerBands[0] : this.barometerBands[this.barometerBands.length - 1]);
    return `${band.label} (${band.from}–${band.to} mb)`;
  }
  /** A small arrow that shows the trend at a glance. */
  get barometerTrendGlyph(): string {
    const trend = this.barometerReading?.trend;
    return trend === 'Rising' ? '▲' : trend === 'Falling' ? '▼' : trend === 'Steady' ? '◆' : '•';
  }
  get barometerTrendInk(): string {
    const trend = this.barometerReading?.trend;
    return trend === 'Rising' ? '#7ef0a6' : trend === 'Falling' ? '#ff8f80' : trend === 'Steady' ? '#f4d35e' : '#9fb0c4';
  }
  /** Where the day's low and high sit on the band ring, as small pips. */
  get barometerLowMark(): { x: number; y: number } | null {
    const low = this.barometerReading?.low;
    return low == null ? null : this.barometerPoint(low, 82.5);
  }
  get barometerHighMark(): { x: number; y: number } | null {
    const high = this.barometerReading?.high;
    return high == null ? null : this.barometerPoint(high, 82.5);
  }
  /** The arc of the dial between two pressures, for the coloured bands. */
  barometerArc(from: number, to: number, radius = 76): string {
    const start = this.barometerPoint(from, radius);
    const end = this.barometerPoint(to, radius);
    // A span wider than half the dial must take the long way round, or SVG
    // draws the short arc across the middle of the face instead of the rim.
    const large = Math.abs(to - from) / (this.barometerMax - this.barometerMin) * 240 > 180 ? 1 : 0;
    return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${radius} ${radius} 0 ${large} 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  }
  get barometerNeedleAngle(): number {
    const mb = this.barometerReading?.mb;
    return this.barometerAngle(mb == null ? 1013 : mb);
  }
  get barometerPressureText(): string {
    const mb = this.barometerReading?.mb;
    return mb == null ? '—' : `${mb.toFixed(1)} mb`;
  }
  get barometerInchesText(): string {
    const inHg = this.barometerReading?.inHg;
    return inHg == null ? '—' : `${inHg.toFixed(2)} in`;
  }
  get barometerRangeText(): string {
    const low = this.barometerReading?.low;
    const high = this.barometerReading?.high;
    if (low == null || high == null) return '—';
    return `${low.toFixed(0)} – ${high.toFixed(0)} mb`;
  }
  get barometerTrendText(): string {
    const reading = this.barometerReading;
    if (!reading || reading.trend === 'Unknown') return 'Unknown';
    const sign = reading.trendChange > 0 ? '+' : '';
    return `${reading.trend} (${sign}${reading.trendChange.toFixed(1)} mb)`;
  }
  getCurrentDate() {
    return new Date();
  }
  getLunarPhase() {
    const now = this.getCurrentDate();
    const day = now.getDate();
    const month = now.getMonth() + 1; 
    const year = now.getFullYear();
    let a = Math.floor((14 - month) / 12);
    let y = year + 4800 - a;
    let m = month + 12 * a - 3;
    const jdn = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
    const daysSinceNewMoon = (jdn - 2451549.5) % 29.530588853;
    const phase = daysSinceNewMoon / 29.530588853;
    if (phase < 0.03 || phase >= 0.97) {
      return 'New Moon';
    } else if (phase < 0.22) {
      return 'Waxing Crescent';
    } else if (phase < 0.28) {
      return 'First Quarter';
    } else if (phase < 0.47) {
      return 'Waxing Gibbous';
    } else if (phase < 0.53) {
      return 'Full Moon';
    } else if (phase < 0.72) {
      return 'Waning Gibbous';
    } else if (phase < 0.78) {
      return 'Last Quarter';
    } else {
      return 'Waning Crescent';
    }
  }
  getLunarPhaseEmoji() {
    const phase = this.getLunarPhase();
    switch (phase) {
      case 'New Moon': return '🌑';
      case 'Waxing Crescent': return '🌒';
      case 'First Quarter': return '🌓';
      case 'Waxing Gibbous': return '🌔';
      case 'Full Moon': return '🌕';
      case 'Waning Gibbous': return '🌖';
      case 'Last Quarter': return '🌗';
      case 'Waning Crescent': return '🌘';
      default: return '🌙';
    }
  }
}