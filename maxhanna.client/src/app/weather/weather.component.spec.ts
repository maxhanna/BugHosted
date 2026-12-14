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
    expect(component.barometerArc(960, 995)).toContain('A 76 76');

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
