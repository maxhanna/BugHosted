import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { WeatherComponent } from './weather.component';

describe('WeatherComponent', () => {
  let component: WeatherComponent;
  let fixture: ComponentFixture<WeatherComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [WeatherComponent],
      // The page's title bar and the app's own widgets are not under test here.
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(WeatherComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens the barometer on a clicked hourly reading', () => {
    const day = {
      date: '2026-03-01',
      hour: [
        { time: '2026-03-01 00:00', pressure_mb: 1012 },
        { time: '2026-03-01 03:00', pressure_mb: 1008 },
        { time: '2026-03-01 06:00', pressure_mb: 1001 },
      ],
    };

    component.openHourBarometer(day, day.hour[2]);

    expect(component.barometerOpen).toBeTrue();
    expect(component.barometerReading?.mb).toBe(1001);
    expect(component.barometerReading?.time).toBe('2026-03-01 06:00');
    expect(component.barometerReading?.inHg).toBeCloseTo(29.56, 2);
    expect(component.barometerReading?.trend).withContext('down over three hours').toBe('Falling');
    expect(component.barometerReading?.low).toBe(1001);
    expect(component.barometerReading?.high).toBe(1012);
    expect(component.barometerReading?.hours.length).toBe(3);
    // 1001 mb sits just past the middle of the 960 to 1060 dial.
    expect(component.barometerNeedleAngle).toBeGreaterThan(-120);
    expect(component.barometerNeedleAngle).toBeLessThan(120);
    // The dial draws its ticks and bands from the same scale.
    expect(component.barometerTicks.length).toBe(21);
    expect(component.barometerArc(960, 995)).toContain('A 76 76 0 0 1');
    // The forecast words follow the long outer arc over the top of the dial,
    // not a short arc through the middle.
    expect(component.barometerWordsPath).toContain('A 104.5 104.5 0 1 1');
    // The numbers are whole millibars, 960 to 1060, and never lose their last digit.
    expect(component.barometerLabels.map((label) => label.text))
      .toEqual(['960', '980', '1000', '1020', '1040', '1060']);
    // The forecast words the dial prints, each over its own span.
    expect(component.barometerBands.map((band) => band.word))
      .toEqual(['STORMY', 'RAIN', 'CHANGE', 'FAIR', 'DRY']);
    expect(component.barometerBands.every((band) => band.offset >= 0 && band.offset <= 100)).toBeTrue();
    expect(component.barometerFineTicks.length).toBe(80);
    expect(component.barometerInchLabels.length).toBe(5);
    expect(component.barometerOutlookText).toBe('Change (999–1016 mb)');
    expect(component.barometerTrendGlyph).toBe('▼');
    // The open popup draws the words, the whole-millibar numbers and the reading.
    fixture.detectChanges();
    const dial = fixture.nativeElement.querySelector('svg.weatherBarometerDial') as SVGElement;
    const words = Array.from(dial.querySelectorAll('textPath')).map((path) => path.textContent?.trim());
    expect(words).toEqual(['STORMY', 'RAIN', 'CHANGE', 'FAIR', 'DRY']);
    expect(words.length).toBe(5);
    const scale = Array.from(dial.querySelectorAll('text.weatherBarometerScale')).map((text) => text.textContent?.trim());
    expect(scale).toEqual(['960', '980', '1000', '1020', '1040', '1060']);

    component.closeBarometer();
    expect(component.barometerOpen).toBeFalse();
  });

  it('reads a clicked day as its average against the day start', () => {
    const day = {
      date: '2026-03-02',
      hour: [
        { time: '2026-03-02 00:00', pressure_mb: 1010 },
        { time: '2026-03-02 12:00', pressure_mb: 1004 },
      ],
    };

    component.openDayBarometer(day);

    expect(component.barometerOpen).toBeTrue();
    expect(component.barometerReading?.title).toBe('Daily average');
    expect(component.barometerReading?.mb).toBe(1007);
    expect(component.barometerReading?.trend).withContext('a little below the day start').toBe('Falling');
  });
});
