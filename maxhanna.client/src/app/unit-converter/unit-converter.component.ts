import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CoinValueService } from '../../services/coin-value.service';

export interface UnitDef {
  id: string;
  name: string;
  symbol: string;
  factor?: number;
  toBase?: (value: number) => number;
  fromBase?: (value: number) => number;
  aliases?: string[];
}

export interface UnitCategory {
  id: string;
  name: string;
  group: string;
  icon: string;
  units: UnitDef[];
  note?: string;
}

interface PinnedConversion {
  category: string;
  from: string;
  to: string;
  ingredient?: string;
}

interface CustomSlot {
  id: string;
  name: string;
  inputLabel: string;
  outputLabel: string;
  formula: string;
}

interface KitchenIngredient {
  id: string;
  name: string;
  gPerCup: number;
}

interface KitchenUnit {
  id: string;
  name: string;
  symbol: string;
  kind: 'volume' | 'mass';
  ml?: number;
  grams?: number;
}

const FALLBACK_CAD_RATES: Record<string, number> = {
  CAD: 1, USD: 1.37, EUR: 1.48, GBP: 1.73, JPY: 0.0091, AUD: 0.9,
  CHF: 1.55, CNY: 0.19, INR: 0.016, MXN: 0.08, NZD: 0.82, SGD: 1.02,
  HKD: 0.175, SEK: 0.13, NOK: 0.13, DKK: 0.198, PLN: 0.34, BRL: 0.25,
  ZAR: 0.075, KRW: 0.00095, BTC: 125000, ETH: 4500, SOL: 250,
  XRP: 3, DOGE: 0.45, USDC: 1.37, USDT: 1.37, ADA: 1, BNB: 900, LTC: 140,
};

const COIN_SYMBOLS: Record<string, string> = {
  Bitcoin: 'BTC', Ethereum: 'ETH', Solana: 'SOL', XRP: 'XRP',
  Dogecoin: 'DOGE', Litecoin: 'LTC', Cardano: 'ADA', 'Binance Coin': 'BNB',
  Binance: 'BNB', Tether: 'USDT', USDCoin: 'USDC', 'USD Coin': 'USDC',
};

@Component({
  selector: 'app-unit-converter',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './unit-converter.component.html',
  styleUrl: './unit-converter.component.css',
})
export class UnitConverterComponent implements OnInit {
  @Input() compact = false;
  @Input() initialCategory = '';
  @Input() initialFrom = '';
  @Input() initialTo = '';
  @Input() showFileConverterLink = true;

  activeCategory = 'length';
  converterValue: number | string = 1;
  converterFrom = 'm';
  converterTo = 'ft';
  quickInput = '';
  quickMessage = '';

  // Kitchen
  ingredients: KitchenIngredient[] = [
    { id: 'flour', name: 'All-purpose flour', gPerCup: 120 },
    { id: 'bread-flour', name: 'Bread flour', gPerCup: 127 },
    { id: 'sugar', name: 'Granulated sugar', gPerCup: 200 },
    { id: 'brown-sugar', name: 'Brown sugar (packed)', gPerCup: 220 },
    { id: 'powdered-sugar', name: 'Powdered sugar', gPerCup: 120 },
    { id: 'butter', name: 'Butter', gPerCup: 227 },
    { id: 'milk', name: 'Milk', gPerCup: 245 },
    { id: 'water', name: 'Water', gPerCup: 236 },
    { id: 'honey', name: 'Honey', gPerCup: 340 },
    { id: 'salt', name: 'Salt', gPerCup: 288 },
    { id: 'oats', name: 'Rolled oats', gPerCup: 90 },
    { id: 'rice', name: 'Uncooked rice', gPerCup: 185 },
    { id: 'cocoa', name: 'Cocoa powder', gPerCup: 85 },
    { id: 'cornstarch', name: 'Cornstarch', gPerCup: 120 },
    { id: 'yogurt', name: 'Yogurt', gPerCup: 245 },
    { id: 'oil', name: 'Cooking oil', gPerCup: 218 },
    { id: 'peanut-butter', name: 'Peanut butter', gPerCup: 258 },
    { id: 'chocolate-chips', name: 'Chocolate chips', gPerCup: 170 },
  ];
  kitchenIngredient = 'flour';
  kitchenValue: number | string = 1;
  kitchenFrom = 'cup';
  kitchenUnits: KitchenUnit[] = [
    { id: 'cup', name: 'US cup', symbol: 'cup', kind: 'volume', ml: 240 },
    { id: 'tbsp', name: 'Tablespoon', symbol: 'tbsp', kind: 'volume', ml: 15 },
    { id: 'tsp', name: 'Teaspoon', symbol: 'tsp', kind: 'volume', ml: 5 },
    { id: 'floz', name: 'US fluid ounce', symbol: 'fl oz', kind: 'volume', ml: 29.5735 },
    { id: 'ml', name: 'Milliliter', symbol: 'ml', kind: 'volume', ml: 1 },
    { id: 'l', name: 'Liter', symbol: 'L', kind: 'volume', ml: 1000 },
    { id: 'g', name: 'Gram', symbol: 'g', kind: 'mass', grams: 1 },
    { id: 'kg', name: 'Kilogram', symbol: 'kg', kind: 'mass', grams: 1000 },
    { id: 'oz', name: 'Ounce', symbol: 'oz', kind: 'mass', grams: 28.3495 },
    { id: 'lb', name: 'Pound', symbol: 'lb', kind: 'mass', grams: 453.592 },
  ];
  ovenTemp: number | string = 350;
  ovenUnit = 'f';
  recipeFromServings: number | string = 4;
  recipeToServings: number | string = 6;
  recipeText = '2 cups flour\n1/2 tsp salt\n3 eggs';

  // Tech
  baseInput = '255';
  baseFrom = '10';
  colorInput = '#4aaaff';
  cssPx: number | string = 16;
  cssRoot: number | string = 16;
  cssRem: number | string = 1;
  timestampInput = new Date().toISOString();
  timestampZone = 'UTC';
  timestampIsUnix = false;
  timeZones = [
    { id: 'UTC', name: 'UTC' },
    { id: 'America/Toronto', name: 'Toronto / New York' },
    { id: 'America/Vancouver', name: 'Vancouver / Los Angeles' },
    { id: 'Europe/London', name: 'London' },
    { id: 'Europe/Berlin', name: 'Berlin / Paris' },
    { id: 'Asia/Tokyo', name: 'Tokyo' },
    { id: 'Asia/Kolkata', name: 'India' },
    { id: 'Australia/Sydney', name: 'Sydney' },
    { id: '', name: 'Device local time' },
  ];

  // Custom formulas
  customSlots: CustomSlot[] = [];
  customInputs: Record<string, number | string> = {};
  customName = '';
  customInputLabel = 'value';
  customOutputLabel = 'result';
  customFormula = 'x*1.13';
  customError = '';

  // Favorites / theme
  pinned: PinnedConversion[] = [];
  amoled = false;

  // Currency
  currencyRates: Record<string, number> = { ...FALLBACK_CAD_RATES };
  currencyNames: Record<string, string> = {};
  currencyLoaded = false;
  currencyStatus = 'Using offline fallback rates';
  currencyStatusIsLive = false;

  readonly groups = [
    { id: 'everyday', name: 'Everyday & Travel' },
    { id: 'kitchen', name: 'Kitchen & Baking' },
    { id: 'tech', name: 'Tech & Dev' },
    { id: 'hardware', name: 'Hardware, DIY & Sizing' },
    { id: 'health', name: 'Health & Science' },
    { id: 'currency', name: 'Currency & Crypto' },
    { id: 'custom', name: 'Custom Formulas' },
  ];

  readonly categories: UnitCategory[] = [
    {
      id: 'temperature', name: 'Temperature', group: 'everyday', icon: '🌡️',
      units: [
        {
          id: 'c', name: 'Celsius', symbol: '°C', aliases: ['c', 'celsius', 'centigrade'],
          toBase: (v) => v, fromBase: (v) => v,
        },
        {
          id: 'f', name: 'Fahrenheit', symbol: '°F', aliases: ['f', 'fahrenheit'],
          toBase: (v) => (v - 32) * 5 / 9, fromBase: (v) => v * 9 / 5 + 32,
        },
        {
          id: 'k', name: 'Kelvin', symbol: 'K', aliases: ['k', 'kelvin'],
          toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15,
        },
      ],
    },
    {
      id: 'length', name: 'Length & Distance', group: 'everyday', icon: '📏',
      units: [
        { id: 'km', name: 'Kilometer', symbol: 'km', factor: 1000, aliases: ['km', 'kilometer', 'kilometre'] },
        { id: 'm', name: 'Meter', symbol: 'm', factor: 1, aliases: ['m', 'meter', 'metre'] },
        { id: 'cm', name: 'Centimeter', symbol: 'cm', factor: 0.01, aliases: ['cm', 'centimeter', 'centimetre'] },
        { id: 'mm', name: 'Millimeter', symbol: 'mm', factor: 0.001, aliases: ['mm', 'millimeter', 'millimetre'] },
        { id: 'mi', name: 'Mile', symbol: 'mi', factor: 1609.344, aliases: ['mi', 'mile', 'miles'] },
        { id: 'yd', name: 'Yard', symbol: 'yd', factor: 0.9144, aliases: ['yd', 'yard', 'yards'] },
        { id: 'ft', name: 'Foot', symbol: 'ft', factor: 0.3048, aliases: ['ft', 'foot', 'feet'] },
        { id: 'in', name: 'Inch', symbol: 'in', factor: 0.0254, aliases: ['in', 'inch', 'inches'] },
        { id: 'nmi', name: 'Nautical mile', symbol: 'nmi', factor: 1852, aliases: ['nmi', 'nauticalmile'] },
      ],
    },
    {
      id: 'mass', name: 'Mass & Weight', group: 'everyday', icon: '⚖️',
      units: [
        { id: 't', name: 'Metric ton', symbol: 't', factor: 1000, aliases: ['tonne', 'metrict', 't'] },
        { id: 'kg', name: 'Kilogram', symbol: 'kg', factor: 1, aliases: ['kg', 'kilogram', 'kilo'] },
        { id: 'g', name: 'Gram', symbol: 'g', factor: 0.001, aliases: ['g', 'gram', 'grams'] },
        { id: 'mg', name: 'Milligram', symbol: 'mg', factor: 0.000001, aliases: ['mg', 'milligram'] },
        { id: 'lb', name: 'Pound', symbol: 'lb', factor: 0.45359237, aliases: ['lb', 'lbs', 'pound', 'pounds'] },
        { id: 'oz', name: 'Ounce', symbol: 'oz', factor: 0.028349523125, aliases: ['oz', 'ounce', 'ounces'] },
        { id: 'st', name: 'Stone', symbol: 'st', factor: 6.35029318, aliases: ['st', 'stone'] },
      ],
    },
    {
      id: 'volume', name: 'Volume & Capacity', group: 'everyday', icon: '🧪',
      units: [
        { id: 'l', name: 'Liter', symbol: 'L', factor: 1, aliases: ['l', 'liter', 'litre', 'liters', 'litres'] },
        { id: 'ml', name: 'Milliliter', symbol: 'mL', factor: 0.001, aliases: ['ml', 'milliliter', 'millilitre'] },
        { id: 'm3', name: 'Cubic meter', symbol: 'm³', factor: 1000, aliases: ['m3', 'cubicmeter', 'cubicmetre'] },
        { id: 'gal', name: 'US gallon', symbol: 'gal', factor: 3.785411784, aliases: ['gal', 'gallon', 'gallons'] },
        { id: 'qt', name: 'US quart', symbol: 'qt', factor: 0.946352946, aliases: ['qt', 'quart'] },
        { id: 'pt', name: 'US pint', symbol: 'pt', factor: 0.473176473, aliases: ['pt', 'pint'] },
        { id: 'cup', name: 'US cup', symbol: 'cup', factor: 0.2365882365, aliases: ['cup', 'cups'] },
        { id: 'floz', name: 'US fluid ounce', symbol: 'fl oz', factor: 0.0295735295625, aliases: ['floz', 'fluidounce'] },
        { id: 'tbsp', name: 'Tablespoon', symbol: 'tbsp', factor: 0.01478676478125, aliases: ['tbsp', 'tablespoon'] },
        { id: 'tsp', name: 'Teaspoon', symbol: 'tsp', factor: 0.00492892159375, aliases: ['tsp', 'teaspoon'] },
        { id: 'galuk', name: 'Imperial gallon', symbol: 'imp gal', factor: 4.54609, aliases: ['galuk', 'imperialgallon'] },
        { id: 'flozuk', name: 'Imperial fluid ounce', symbol: 'imp fl oz', factor: 0.0284130625, aliases: ['flozuk', 'imperialfluidounce'] },
        { id: 'boardft', name: 'Board foot (lumber)', symbol: 'bd ft', factor: 2.359737216, aliases: ['boardft', 'boardfoot', 'bdft'] },
      ],
    },
    {
      id: 'speed', name: 'Speed', group: 'everyday', icon: '🏎️',
      units: [
        { id: 'ms', name: 'Meters per second', symbol: 'm/s', factor: 1, aliases: ['ms', 'm/s', 'meterspersecond'] },
        { id: 'kmh', name: 'Kilometers per hour', symbol: 'km/h', factor: 1 / 3.6, aliases: ['kmh', 'km/h', 'kph'] },
        { id: 'mph', name: 'Miles per hour', symbol: 'mph', factor: 0.44704, aliases: ['mph', 'milesperhour'] },
        { id: 'knot', name: 'Knot', symbol: 'kn', factor: 0.5144444444, aliases: ['knot', 'knots', 'kn'] },
        { id: 'fts', name: 'Feet per second', symbol: 'ft/s', factor: 0.3048, aliases: ['fts', 'ft/s'] },
      ],
    },
    {
      id: 'fuel', name: 'Fuel Efficiency', group: 'everyday', icon: '⛽',
      note: 'mpg is US gallons. Fuel economy is inverse: lower L/100 km is better.',
      units: [
        {
          id: 'l100', name: 'Liters per 100 km', symbol: 'L/100 km', aliases: ['l100', 'l/100km', 'l/100km'],
          toBase: (v) => v, fromBase: (v) => v,
        },
        {
          id: 'mpgus', name: 'US miles per gallon', symbol: 'mpg', aliases: ['mpg', 'mpgus'],
          toBase: (v) => v > 0 ? 235.214583 / v : NaN, fromBase: (v) => v > 0 ? 235.214583 / v : NaN,
        },
        {
          id: 'mpguk', name: 'Imperial miles per gallon', symbol: 'imp mpg', aliases: ['mpguk', 'imperialmpg'],
          toBase: (v) => v > 0 ? 282.4809363 / v : NaN, fromBase: (v) => v > 0 ? 282.4809363 / v : NaN,
        },
        {
          id: 'kml', name: 'Kilometers per liter', symbol: 'km/L', aliases: ['kml', 'km/l'],
          toBase: (v) => v > 0 ? 100 / v : NaN, fromBase: (v) => v > 0 ? 100 / v : NaN,
        },
      ],
    },

    // Hardware, DIY & sizing
    {
      id: 'pressure', name: 'Pressure', group: 'hardware', icon: '🛞',
      units: [
        { id: 'pa', name: 'Pascal', symbol: 'Pa', factor: 1, aliases: ['pa', 'pascal'] },
        { id: 'kpa', name: 'Kilopascal', symbol: 'kPa', factor: 1000, aliases: ['kpa', 'kilopascal'] },
        { id: 'mpa', name: 'Megapascal', symbol: 'MPa', factor: 1e6, aliases: ['mpa', 'megapascal'] },
        { id: 'bar', name: 'Bar', symbol: 'bar', factor: 100000, aliases: ['bar'] },
        { id: 'psi', name: 'Pounds per square inch', symbol: 'psi', factor: 6894.757293168, aliases: ['psi'] },
        { id: 'atm', name: 'Atmosphere', symbol: 'atm', factor: 101325, aliases: ['atm', 'atmosphere'] },
        { id: 'mmhg', name: 'Millimeter of mercury', symbol: 'mmHg', factor: 133.322387415, aliases: ['mmhg', 'torr'] },
        { id: 'inhg', name: 'Inch of mercury', symbol: 'inHg', factor: 3386.389, aliases: ['inhg'] },
        { id: 'kgcm2', name: 'kgf/cm²', symbol: 'kgf/cm²', factor: 98066.5, aliases: ['kgcm2', 'kgf/cm2'] },
      ],
    },
    {
      id: 'torque', name: 'Torque', group: 'hardware', icon: '🔧',
      units: [
        { id: 'nm', name: 'Newton-meter', symbol: 'N·m', factor: 1, aliases: ['nm', 'newtonmeter'] },
        { id: 'lbft', name: 'Foot-pound', symbol: 'lbf·ft', factor: 1.3558179483314, aliases: ['lbft', 'ftlb', 'ft-lb', 'footpound'] },
        { id: 'lbin', name: 'Inch-pound', symbol: 'lbf·in', factor: 0.1129848290276, aliases: ['lbin', 'inlb', 'in-lb', 'inchpound'] },
        { id: 'kgfm', name: 'Kilogram-force meter', symbol: 'kgf·m', factor: 9.80665, aliases: ['kgfm', 'kgf-m'] },
      ],
    },
    {
      id: 'power', name: 'Power', group: 'hardware', icon: '⚡',
      units: [
        { id: 'w', name: 'Watt', symbol: 'W', factor: 1, aliases: ['w', 'watt', 'watts'] },
        { id: 'kw', name: 'Kilowatt', symbol: 'kW', factor: 1000, aliases: ['kw', 'kilowatt'] },
        { id: 'mw', name: 'Megawatt', symbol: 'MW', factor: 1e6, aliases: ['mw', 'megawatt'] },
        { id: 'hp', name: 'Mechanical horsepower', symbol: 'hp', factor: 745.699871582, aliases: ['hp', 'horsepower'] },
        { id: 'ps', name: 'Metric horsepower', symbol: 'PS', factor: 735.49875, aliases: ['ps', 'metrichorsepower'] },
        { id: 'btuh', name: 'BTU per hour', symbol: 'BTU/h', factor: 0.2930710701722, aliases: ['btuh', 'btu/h'] },
      ],
    },
    {
      id: 'energy', name: 'Energy', group: 'hardware', icon: '🔋',
      units: [
        { id: 'j', name: 'Joule', symbol: 'J', factor: 1, aliases: ['j', 'joule'] },
        { id: 'kj', name: 'Kilojoule', symbol: 'kJ', factor: 1000, aliases: ['kj', 'kilojoule'] },
        { id: 'wh', name: 'Watt-hour', symbol: 'Wh', factor: 3600, aliases: ['wh', 'watthour'] },
        { id: 'kwh', name: 'Kilowatt-hour', symbol: 'kWh', factor: 3600000, aliases: ['kwh', 'kilowatthour'] },
        { id: 'btu', name: 'BTU', symbol: 'BTU', factor: 1055.05585262, aliases: ['btu'] },
        { id: 'cal', name: 'Calorie (small)', symbol: 'cal', factor: 4.184, aliases: ['cal', 'calorie'] },
        { id: 'kcal', name: 'Kilocalorie (food calorie)', symbol: 'kcal', factor: 4184, aliases: ['kcal', 'kilocalorie'] },
        { id: 'ftlb', name: 'Foot-pound force', symbol: 'ft·lbf', factor: 1.3558179483, aliases: ['ftlb', 'footpoundforce'] },
      ],
    },
    {
      id: 'area', name: 'Area & Lumber', group: 'hardware', icon: '📐',
      units: [
        { id: 'm2', name: 'Square meter', symbol: 'm²', factor: 1, aliases: ['m2', 'sqm', 'squaremeter'] },
        { id: 'cm2', name: 'Square centimeter', symbol: 'cm²', factor: 0.0001, aliases: ['cm2', 'sqcm'] },
        { id: 'mm2', name: 'Square millimeter', symbol: 'mm²', factor: 0.000001, aliases: ['mm2', 'sqmm'] },
        { id: 'km2', name: 'Square kilometer', symbol: 'km²', factor: 1e6, aliases: ['km2', 'sqkm'] },
        { id: 'ha', name: 'Hectare', symbol: 'ha', factor: 10000, aliases: ['ha', 'hectare'] },
        { id: 'acre', name: 'Acre', symbol: 'ac', factor: 4046.8564224, aliases: ['acre', 'acres', 'ac'] },
        { id: 'ft2', name: 'Square foot', symbol: 'ft²', factor: 0.09290304, aliases: ['ft2', 'sqft', 'squarefoot'] },
        { id: 'in2', name: 'Square inch', symbol: 'in²', factor: 0.00064516, aliases: ['in2', 'sqin', 'squareinch'] },
        { id: 'yd2', name: 'Square yard', symbol: 'yd²', factor: 0.83612736, aliases: ['yd2', 'sqyd', 'squareyard'] },
      ],
    },
    {
      id: 'wire', name: 'Wire Gauge (AWG)', group: 'hardware', icon: '🔌',
      note: 'AWG uses the standard copper wire gauge formula (area in mm²).',
      units: [
        {
          id: 'awg', name: 'American Wire Gauge', symbol: 'AWG', aliases: ['awg', 'gauge'],
          toBase: (v) => {
            const d = 0.127 * Math.pow(92, (36 - v) / 39);
            return Math.PI / 4 * d * d;
          },
          fromBase: (v) => {
            if (!(v > 0)) return NaN;
            const d0 = 0.127;
            return 36 - 39 * Math.log(v / (Math.PI / 4 * d0 * d0)) / Math.log(92);
          },
        },
        { id: 'mm2', name: 'Square millimeter', symbol: 'mm²', factor: 1, aliases: ['mm2', 'sqmm'] },
        { id: 'in2', name: 'Square inch', symbol: 'in²', factor: 645.16, aliases: ['in2', 'sqin'] },
      ],
    },
    {
      id: 'shoe', name: 'Shoe Sizes', group: 'hardware', icon: '👟',
      note: 'Approximate adult sizes. Fit varies by brand; use as a guide only.',
      units: [
        { id: 'cm', name: 'Foot length (cm)', symbol: 'cm', factor: 1, aliases: ['cm', 'footlength'] },
        {
          id: 'eu', name: 'EU size', symbol: 'EU', aliases: ['eu', 'european'],
          toBase: (v) => (v - 2) / 1.5, fromBase: (v) => v * 1.5 + 2,
        },
        {
          id: 'usm', name: 'US men', symbol: 'US M', aliases: ['usm', 'usmen', 'mens'],
          toBase: (v) => (v + 22) * 2.54 / 3, fromBase: (v) => v * 3 / 2.54 - 22,
        },
        {
          id: 'usw', name: 'US women', symbol: 'US W', aliases: ['usw', 'uswomen', 'womens'],
          toBase: (v) => (v + 21) * 2.54 / 3, fromBase: (v) => v * 3 / 2.54 - 21,
        },
        {
          id: 'uk', name: 'UK size', symbol: 'UK', aliases: ['uk'],
          toBase: (v) => (v + 23.5) * 2.54 / 3, fromBase: (v) => v * 3 / 2.54 - 23.5,
        },
      ],
    },
    {
      id: 'clothing', name: 'Clothing Sizes', group: 'hardware', icon: '👕',
      note: 'Approximate body chest/waist measurement in centimeters.',
      units: [
        { id: 'cm', name: 'Body measurement (cm)', symbol: 'cm', factor: 1, aliases: ['cm'] },
        { id: 'xs', name: 'XS', symbol: 'XS', factor: 81, aliases: ['xs'] },
        { id: 's', name: 'S', symbol: 'S', factor: 89, aliases: ['s', 'small'] },
        { id: 'm', name: 'M', symbol: 'M', factor: 97, aliases: ['m', 'medium'] },
        { id: 'l', name: 'L', symbol: 'L', factor: 107, aliases: ['l', 'large'] },
        { id: 'xl', name: 'XL', symbol: 'XL', factor: 117, aliases: ['xl', 'xlarge'] },
        { id: 'xxl', name: 'XXL', symbol: 'XXL', factor: 127, aliases: ['xxl', '2xl'] },
      ],
    },

    // Tech & Dev numeric categories
    {
      id: 'data', name: 'Data Storage', group: 'tech', icon: '💾',
      note: 'KB/MB/GB use decimal (1000). KiB/MiB/GiB use binary (1024).',
      units: [
        { id: 'b', name: 'Byte', symbol: 'B', factor: 1, aliases: ['b', 'byte', 'bytes'] },
        { id: 'bit', name: 'Bit', symbol: 'bit', factor: 0.125, aliases: ['bit', 'bits'] },
        { id: 'kb', name: 'Kilobyte (1000)', symbol: 'KB', factor: 1000, aliases: ['kb', 'kilobyte'] },
        { id: 'kib', name: 'Kibibyte (1024)', symbol: 'KiB', factor: 1024, aliases: ['kib', 'kibibyte'] },
        { id: 'mb', name: 'Megabyte (1000²)', symbol: 'MB', factor: 1e6, aliases: ['mb', 'megabyte'] },
        { id: 'mib', name: 'Mebibyte (1024²)', symbol: 'MiB', factor: 1048576, aliases: ['mib', 'mebibyte'] },
        { id: 'gb', name: 'Gigabyte (1000³)', symbol: 'GB', factor: 1e9, aliases: ['gb', 'gigabyte'] },
        { id: 'gib', name: 'Gibibyte (1024³)', symbol: 'GiB', factor: 1073741824, aliases: ['gib', 'gibibyte'] },
        { id: 'tb', name: 'Terabyte (1000⁴)', symbol: 'TB', factor: 1e12, aliases: ['tb', 'terabyte'] },
        { id: 'tib', name: 'Tebibyte (1024⁴)', symbol: 'TiB', factor: 1099511627776, aliases: ['tib', 'tebibyte'] },
      ],
    },
    {
      id: 'transfer', name: 'Data Transfer', group: 'tech', icon: '📡',
      units: [
        { id: 'bps', name: 'Bit per second', symbol: 'bit/s', factor: 1, aliases: ['bps', 'bit/s'] },
        { id: 'kbps', name: 'Kilobit per second', symbol: 'kbps', factor: 1000, aliases: ['kbps', 'kb/s'] },
        { id: 'mbps', name: 'Megabit per second', symbol: 'Mbps', factor: 1e6, aliases: ['mbps', 'mbit/s'] },
        { id: 'gbps', name: 'Gigabit per second', symbol: 'Gbps', factor: 1e9, aliases: ['gbps'] },
        { id: 'kibs', name: 'Kibibyte per second', symbol: 'KiB/s', factor: 8192, aliases: ['kibs', 'kib/s'] },
        { id: 'mbs', name: 'Megabyte per second', symbol: 'MB/s', factor: 8e6, aliases: ['mbs', 'mb/s', 'megabytespersecond'] },
        { id: 'gbs', name: 'Gigabyte per second', symbol: 'GB/s', factor: 8e9, aliases: ['gbs', 'gb/s'] },
      ],
    },

    // Health & Science
    {
      id: 'glucose', name: 'Blood Glucose', group: 'health', icon: '🩸',
      note: 'Approximate plasma glucose conversion.',
      units: [
        { id: 'mgdl', name: 'Milligrams per deciliter', symbol: 'mg/dL', factor: 1, aliases: ['mgdl', 'mg/dl'] },
        { id: 'mmoll', name: 'Millimoles per liter', symbol: 'mmol/L', factor: 18.0182, aliases: ['mmoll', 'mmol/l'] },
      ],
    },
    {
      id: 'angle', name: 'Angles', group: 'health', icon: '📐',
      units: [
        { id: 'deg', name: 'Degree', symbol: '°', factor: Math.PI / 180, aliases: ['deg', 'degree', 'degrees'] },
        { id: 'rad', name: 'Radian', symbol: 'rad', factor: 1, aliases: ['rad', 'radian', 'radians'] },
        { id: 'grad', name: 'Gradian', symbol: 'grad', factor: Math.PI / 200, aliases: ['grad', 'gradian'] },
        { id: 'turn', name: 'Turn', symbol: 'turn', factor: Math.PI * 2, aliases: ['turn', 'revolution'] },
        { id: 'arcmin', name: 'Arcminute', symbol: '′', factor: Math.PI / 10800, aliases: ['arcmin', 'arcminute'] },
        { id: 'arcsec', name: 'Arcsecond', symbol: '″', factor: Math.PI / 648000, aliases: ['arcsec', 'arcsecond'] },
      ],
    },
    {
      id: 'frequency', name: 'Frequency & Wavelength', group: 'health', icon: '📻',
      note: 'Wavelength assumes light in a vacuum (c = 299,792,458 m/s).',
      units: [
        { id: 'hz', name: 'Hertz', symbol: 'Hz', factor: 1, aliases: ['hz', 'hertz'] },
        { id: 'khz', name: 'Kilohertz', symbol: 'kHz', factor: 1000, aliases: ['khz', 'kilohertz'] },
        { id: 'mhz', name: 'Megahertz', symbol: 'MHz', factor: 1e6, aliases: ['mhz', 'megahertz'] },
        { id: 'ghz', name: 'Gigahertz', symbol: 'GHz', factor: 1e9, aliases: ['ghz', 'gigahertz'] },
        {
          id: 'wl-m', name: 'Wavelength (m)', symbol: 'm', aliases: ['wlm'],
          toBase: (v) => v > 0 ? 299792458 / v : NaN,
          fromBase: (v) => v > 0 ? 299792458 / v : NaN,
        },
        {
          id: 'wl-cm', name: 'Wavelength (cm)', symbol: 'cm', aliases: ['wlcm'],
          toBase: (v) => v > 0 ? 299792458 / (v / 100) : NaN,
          fromBase: (v) => v > 0 ? 299792458 / v * 100 : NaN,
        },
        {
          id: 'wl-mm', name: 'Wavelength (mm)', symbol: 'mm', aliases: ['wlmm'],
          toBase: (v) => v > 0 ? 299792458 / (v / 1000) : NaN,
          fromBase: (v) => v > 0 ? 299792458 / v * 1000 : NaN,
        },
        {
          id: 'wl-nm', name: 'Wavelength (nm)', symbol: 'nm', aliases: ['wlnm'],
          toBase: (v) => v > 0 ? 299792458 / (v / 1e9) : NaN,
          fromBase: (v) => v > 0 ? 299792458 / v * 1e9 : NaN,
        },
      ],
    },
    {
      id: 'density', name: 'Density', group: 'health', icon: '🧱',
      units: [
        { id: 'kgm3', name: 'Kilogram per cubic meter', symbol: 'kg/m³', factor: 1, aliases: ['kgm3', 'kg/m3'] },
        { id: 'gcm3', name: 'Gram per cubic centimeter', symbol: 'g/cm³', factor: 1000, aliases: ['gcm3', 'g/cm3'] },
        { id: 'gml', name: 'Gram per milliliter', symbol: 'g/mL', factor: 1000, aliases: ['gml', 'g/ml'] },
        { id: 'gl', name: 'Gram per liter', symbol: 'g/L', factor: 0.001, aliases: ['gl', 'g/l'] },
        { id: 'lbft3', name: 'Pound per cubic foot', symbol: 'lb/ft³', factor: 16.01846337, aliases: ['lbft3', 'lb/ft3'] },
        { id: 'lbgal', name: 'Pound per US gallon', symbol: 'lb/gal', factor: 119.8264273, aliases: ['lbgal', 'lb/gal'] },
      ],
    },
  ];

  private readonly currencyCategory: UnitCategory = {
    id: 'currency', name: 'Currency & Crypto', group: 'currency', icon: '💱', units: [],
  };

  readonly specialCategories: UnitCategory[] = [
    { id: 'currency', name: 'Currency & Crypto', group: 'currency', icon: '💱', units: [] },
    { id: 'kitchen', name: 'Kitchen & Baking', group: 'kitchen', icon: '🍳', units: [] },
    { id: 'tech', name: 'Bases, Color, CSS & Time', group: 'tech', icon: '🛠️', units: [] },
    { id: 'custom', name: 'Custom Formulas', group: 'custom', icon: '🧩', units: [] },
  ];

  private aliasIndex: Record<string, { category: string; unit: string; kitchen?: boolean }> = {};

  constructor(private coinValueService: CoinValueService) {}

  ngOnInit(): void {
    this.loadLocalState();
    this.buildAliasIndex();
    this.loadCurrencyRates();
    if (this.initialCategory) {
      this.activeCategory = this.initialCategory;
    } else {
      this.activeCategory = 'kitchen';
      this.converterFrom = 'm';
      this.converterTo = 'ft';
    }
    if (this.initialFrom) this.converterFrom = this.initialFrom;
    if (this.initialTo) this.converterTo = this.initialTo;
    if (this.activeCategory === 'currency') {
      if (!this.initialFrom) this.converterFrom = 'USD';
      if (!this.initialTo) this.converterTo = 'CAD';
    }
  }

  // ---------- Categories and generic conversion ----------

  get allCategories(): UnitCategory[] {
    return [...this.categories, ...this.specialCategories];
  }

  categoriesForGroup(groupId: string): UnitCategory[] {
    if (groupId === 'kitchen' || groupId === 'tech' || groupId === 'custom') {
      const special = this.specialCategories.find((c) => c.group === groupId && c.id === groupId);
      const extras = this.categories.filter((c) => c.group === groupId);
      return special ? [special, ...extras] : extras;
    }
    if (groupId === 'currency') {
      return this.specialCategories.filter((c) => c.group === 'currency');
    }
    return this.categories.filter((c) => c.group === groupId);
  }

  get activeCategoryDef(): UnitCategory | undefined {
    if (this.activeCategory === 'currency') {
      return { ...this.currencyCategory, units: this.currencyUnits };
    }
    return this.allCategories.find((c) => c.id === this.activeCategory);
  }

  get activeUnits(): UnitDef[] {
    return this.activeCategoryDef?.units ?? [];
  }

  selectCategory(categoryId: string): void {
    this.activeCategory = categoryId;
    this.quickMessage = '';
    if (categoryId === 'currency') {
      if (!this.currencyUnits.some((u) => u.id === this.converterFrom)) this.converterFrom = 'USD';
      if (!this.currencyUnits.some((u) => u.id === this.converterTo)) this.converterTo = 'CAD';
      this.converterValue = 1;
    } else if (categoryId !== 'kitchen' && categoryId !== 'tech' && categoryId !== 'custom') {
      const units = this.activeUnits;
      if (!units.some((u) => u.id === this.converterFrom)) this.converterFrom = units[0]?.id ?? '';
      if (!units.some((u) => u.id === this.converterTo) || this.converterTo === this.converterFrom) {
        this.converterTo = units.find((u) => u.id !== this.converterFrom)?.id ?? units[0]?.id ?? '';
      }
    }
  }

  get categoryUnitMap(): Record<string, UnitDef> {
    const map: Record<string, UnitDef> = {};
    for (const unit of this.activeUnits) map[unit.id] = unit;
    return map;
  }

  convert(categoryId: string, fromId: string, toId: string, value: number): number | null {
    if (!Number.isFinite(value)) return null;
    let units: UnitDef[];
    if (categoryId === 'currency') units = this.currencyUnits;
    else units = this.allCategories.find((c) => c.id === categoryId)?.units ?? [];
    const from = units.find((u) => u.id === fromId);
    const to = units.find((u) => u.id === toId);
    if (!from || !to) return null;
    const toBase = (unit: UnitDef, v: number) => unit.toBase ? unit.toBase(v) : v * (unit.factor ?? 1);
    const fromBase = (unit: UnitDef, v: number) => unit.fromBase ? unit.fromBase(v) : v / (unit.factor ?? 1);
    const base = toBase(from, value);
    const result = fromBase(to, base);
    return Number.isFinite(result) ? result : null;
  }

  get convertedResult(): string {
    const value = this.toNumber(this.converterValue);
    if (value === null) return '—';
    if (this.activeCategory === 'kitchen') return '—';
    if (this.activeCategory === 'tech' || this.activeCategory === 'custom') return '—';
    const result = this.convert(this.activeCategory, this.converterFrom, this.converterTo, value);
    return result === null ? '—' : this.formatNumber(result);
  }

  get outputRows(): Array<{ unit: UnitDef; value: string }> {
    if (this.activeCategory === 'kitchen' || this.activeCategory === 'tech' || this.activeCategory === 'custom') return [];
    const value = this.toNumber(this.converterValue);
    if (value === null) return [];
    return this.activeUnits.map((unit) => {
      const result = this.convert(this.activeCategory, this.converterFrom, unit.id, value);
      return { unit, value: result === null ? '—' : this.formatNumber(result) };
    });
  }

  swapUnits(): void {
    const from = this.converterFrom;
    this.converterFrom = this.converterTo;
    this.converterTo = from;
  }

  // ---------- Currency ----------

  get currencyUnits(): UnitDef[] {
    const order = ['CAD', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CHF', 'CNY', 'INR', 'MXN', 'NZD', 'SGD',
      'BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'USDC', 'USDT', 'ADA', 'BNB', 'LTC'];
    const ids = Object.keys(this.currencyRates);
    ids.sort((a, b) => {
      const ai = order.indexOf(a);
      const bi = order.indexOf(b);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
      return a.localeCompare(b);
    });
    return ids.map((id) => ({
      id,
      name: this.currencyNames[id] || this.currencyDisplayName(id),
      symbol: id,
      factor: this.currencyRates[id] ?? 1,
      aliases: [id.toLowerCase()],
    }));
  }

  private currencyDisplayName(id: string): string {
    const names: Record<string, string> = {
      CAD: 'Canadian dollar', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound',
      JPY: 'Japanese yen', AUD: 'Australian dollar', CHF: 'Swiss franc',
      CNY: 'Chinese yuan', INR: 'Indian rupee', MXN: 'Mexican peso',
      NZD: 'New Zealand dollar', SGD: 'Singapore dollar', BTC: 'Bitcoin',
      ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', DOGE: 'Dogecoin',
      USDC: 'USD Coin', USDT: 'Tether', ADA: 'Cardano', BNB: 'BNB', LTC: 'Litecoin',
      HKD: 'Hong Kong dollar', SEK: 'Swedish krona', NOK: 'Norwegian krone',
      DKK: 'Danish krone', PLN: 'Polish zloty', BRL: 'Brazilian real',
      ZAR: 'South African rand', KRW: 'South Korean won',
    };
    return names[id] || id;
  }

  async loadCurrencyRates(): Promise<void> {
    if (this.currencyLoaded) return;
    this.currencyLoaded = true;
    try {
      const liveRates: Record<string, number> = {};
      const liveNames: Record<string, string> = {};
      const popularFiat = ['CAD', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CHF', 'CNY', 'INR', 'MXN', 'NZD', 'SGD'];
      let fiatNames: string[] = popularFiat;
      try {
        const names = await this.coinValueService.getUniqueCurrencyNames();
        if (Array.isArray(names) && names.length) {
          fiatNames = Array.from(new Set([...popularFiat, ...names.slice(0, 30)]));
        }
      } catch { /* offline */ }

      const fiatResults = await Promise.all(fiatNames.map(async (code) => {
        try {
          const rate = await this.coinValueService.getLatestCurrencyValuesByName(code) as any;
          if (rate && Number.isFinite(Number(rate.rate)) && Number(rate.rate) > 0) {
            const base = String(rate.baseCurrency || 'CAD').toUpperCase();
            const cadPerUnit = base === 'CAD' ? 1 / Number(rate.rate) : Number(rate.rate);
            return [code.toUpperCase(), cadPerUnit] as const;
          }
        } catch { /* ignore one currency */ }
        return null;
      }));
      for (const item of fiatResults) {
        if (item && Number.isFinite(item[1]) && item[1] > 0) liveRates[item[0]] = item[1];
      }
      liveRates['CAD'] = 1;

      try {
        const coins = await this.coinValueService.getLatestCoinValues();
        if (Array.isArray(coins)) {
          for (const coin of coins) {
            const name = String(coin?.name ?? '');
            const symbol = COIN_SYMBOLS[name] || name.toUpperCase();
            if (!symbol || !Number.isFinite(Number(coin?.valueCAD)) || Number(coin.valueCAD) <= 0) continue;
            liveRates[symbol] = Number(coin.valueCAD);
            liveNames[symbol] = name;
          }
        }
      } catch { /* offline */ }

      // Blend live data over fallback. Keep cached rates for anything missing.
      if (Object.keys(liveRates).length > 2) {
        this.currencyRates = { ...this.currencyRates, ...liveRates };
        this.currencyNames = { ...this.currencyNames, ...liveNames };
        this.currencyStatusIsLive = true;
        this.currencyStatus = 'Live rates loaded';
        this.saveCurrencyCache();
      } else {
        this.currencyStatus = 'Using offline cached/fallback rates';
      }
    } catch {
      this.currencyStatus = 'Using offline cached/fallback rates';
    }
  }

  private saveCurrencyCache(): void {
    try {
      localStorage.setItem('unit-converter-currency-v1', JSON.stringify({
        rates: this.currencyRates,
        names: this.currencyNames,
        savedAt: Date.now(),
      }));
    } catch { /* storage unavailable */ }
  }

  private readCurrencyCache(): void {
    try {
      const raw = localStorage.getItem('unit-converter-currency-v1');
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data?.rates && typeof data.rates === 'object') {
        this.currencyRates = { ...this.currencyRates, ...data.rates };
      }
      if (data?.names && typeof data.names === 'object') {
        this.currencyNames = data.names;
      }
      if (data?.savedAt) {
        this.currencyStatus = `Cached rates · ${new Date(data.savedAt).toLocaleString()}`;
      }
    } catch { /* ignore corrupt cache */ }
  }

  // ---------- Kitchen ----------

  get activeIngredient(): KitchenIngredient {
    return this.ingredients.find((i) => i.id === this.kitchenIngredient) ?? this.ingredients[0];
  }

  private kitchenGrams(): number | null {
    const value = this.toNumber(this.kitchenValue);
    if (value === null) return null;
    const unit = this.kitchenUnits.find((u) => u.id === this.kitchenFrom);
    if (!unit) return null;
    if (unit.kind === 'mass') return value * (unit.grams ?? 1);
    const gramsPerMl = this.activeIngredient.gPerCup / 240;
    return value * (unit.ml ?? 1) * gramsPerMl;
  }

  get kitchenRows(): Array<{ id: string; label: string; value: string }> {
    const grams = this.kitchenGrams();
    if (grams === null) return [];
    const gPerCup = this.activeIngredient.gPerCup;
    const gramsPerMl = gPerCup / 240;
    const ml = grams / gramsPerMl;
    const rows: Array<{ id: string; label: string; value: string }> = [
      { id: 'cup', label: 'cups', value: this.formatNumber(ml / 240) },
      { id: 'tbsp', label: 'tbsp', value: this.formatNumber(ml / 15) },
      { id: 'tsp', label: 'tsp', value: this.formatNumber(ml / 5) },
      { id: 'ml', label: 'ml', value: this.formatNumber(ml) },
      { id: 'floz', label: 'fl oz', value: this.formatNumber(ml / 29.5735) },
      { id: 'g', label: 'g', value: this.formatNumber(grams) },
      { id: 'oz', label: 'oz', value: this.formatNumber(grams / 28.3495) },
      { id: 'lb', label: 'lb', value: this.formatNumber(grams / 453.592) },
    ];
    return rows;
  }

  swapKitchenUnits(): void {
    // Cycle between mass and volume for quick switching.
    const next = this.kitchenUnits.find((u) => u.kind !== (this.kitchenUnits.find((x) => x.id === this.kitchenFrom)?.kind ?? 'volume'));
    if (next) this.kitchenFrom = next.id;
  }

  get ovenRows(): Array<{ label: string; value: string }> {
    const value = this.toNumber(this.ovenTemp);
    if (value === null) return [];
    const c = this.convert('temperature', this.ovenUnit.toLowerCase(), 'c', value);
    if (c === null) return [];
    const f = c * 9 / 5 + 32;
    const k = c + 273.15;
    const gas = (f - 250) / 25;
    return [
      { label: '°C', value: `${this.formatNumber(c)} °C` },
      { label: '°F', value: `${this.formatNumber(f)} °F` },
      { label: 'K', value: `${this.formatNumber(k)} K` },
      { label: 'Gas mark', value: Math.abs(gas - Math.round(gas)) < 0.25 ? `Gas ${Math.round(gas)}` : `≈ Gas ${this.formatNumber(gas)}` },
    ];
  }

  get recipeScale(): number {
    const from = this.toNumber(this.recipeFromServings);
    const to = this.toNumber(this.recipeToServings);
    if (!from || from <= 0 || to === null || to <= 0) return 1;
    return to / from;
  }

  get recipeScaledText(): string {
    const scale = this.recipeScale;
    return this.recipeText.split(/\r?\n/).map((line) => {
      const match = line.match(/^(\s*)(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)(\s+)(.*)$/);
      if (!match) return line;
      const amount = this.parseAmount(match[2]);
      if (amount === null) return line;
      const scaled = amount * scale;
      return `${match[1]}${this.formatScaledAmount(scaled)}${match[3]}${match[4]}`;
    }).join('\n');
  }

  private parseAmount(text: string): number | null {
    const mixed = text.trim().match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
    const fraction = text.trim().match(/^(\d+)\/(\d+)$/);
    if (fraction) return Number(fraction[1]) / Number(fraction[2]);
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
  }

  private formatScaledAmount(value: number): string {
    if (Math.abs(value - Math.round(value)) < 0.01) return String(Math.round(value));
    return String(Number(value.toFixed(2)));
  }

  // ---------- Tech ----------

  get baseRows(): Array<{ label: string; value: string }> {
    const raw = (this.baseInput || '').trim().replace(/^0x/i, '').replace(/^0b/i, '').replace(/^0o/i, '');
    if (!raw) return [];
    try {
      const from = Number(this.baseFrom);
      const digits = '0123456789abcdef'.slice(0, from);
      const clean = raw.toLowerCase();
      if (![...clean].every((ch) => digits.includes(ch))) return [];
      const value = parseInt(clean, from);
      if (!Number.isFinite(value)) return [];
      const bits = Math.abs(value).toString(2);
      return [
        { label: 'Decimal', value: value.toString(10) },
        { label: 'Hex', value: `0x${value.toString(16).toUpperCase()}` },
        { label: 'Binary', value: `0b${bits}` },
        { label: 'Octal', value: `0o${value.toString(8)}` },
      ];
    } catch {
      return [];
    }
  }

  get colorRows(): Array<{ label: string; value: string }> {
    const parsed = this.parseColor(this.colorInput);
    if (!parsed) return [];
    const { r, g, b } = parsed;
    const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    const hsl = this.rgbToHsl(r, g, b);
    return [
      { label: 'HEX', value: hex },
      { label: 'RGB', value: `rgb(${r}, ${g}, ${b})` },
      { label: 'HSL', value: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)` },
      { label: 'CMYK', value: this.rgbToCmyk(r, g, b) },
    ];
  }

  private parseColor(text: string): { r: number; g: number; b: number } | null {
    const raw = (text || '').trim();
    const hex = raw.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      let h = hex[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
      };
    }
    const rgb = raw.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i);
    if (rgb) {
      return {
        r: Math.min(255, Number(rgb[1])),
        g: Math.min(255, Number(rgb[2])),
        b: Math.min(255, Number(rgb[3])),
      };
    }
    return null;
  }

  private rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)); break;
        case gn: h = ((bn - rn) / d + 2); break;
        default: h = ((rn - gn) / d + 4); break;
      }
      h *= 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  private rgbToCmyk(r: number, g: number, b: number): string {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const k = 1 - Math.max(rn, gn, bn);
    if (k >= 1) return 'cmyk(0%, 0%, 0%, 100%)';
    const c = ((1 - rn - k) / (1 - k)) * 100;
    const m = ((1 - gn - k) / (1 - k)) * 100;
    const y = ((1 - bn - k) / (1 - k)) * 100;
    return `cmyk(${Math.round(c)}%, ${Math.round(m)}%, ${Math.round(y)}%, ${Math.round(k * 100)}%)`;
  }

  get cssRows(): Array<{ label: string; value: string }> {
    const px = this.toNumber(this.cssPx);
    const root = this.toNumber(this.cssRoot);
    const rem = this.toNumber(this.cssRem);
    const rows: Array<{ label: string; value: string }> = [];
    if (px !== null && root && root > 0) {
      rows.push({ label: `${this.formatNumber(px)} px in rem`, value: `${this.formatNumber(px / root)}rem` });
      rows.push({ label: `${this.formatNumber(px)} px in pt`, value: `${this.formatNumber(px * 0.75)}pt` });
    }
    if (rem !== null && root && root > 0) {
      rows.push({ label: `${this.formatNumber(rem)} rem in px`, value: `${this.formatNumber(rem * root)}px` });
    }
    if (root && root > 0) rows.push({ label: '1rem root size', value: `${this.formatNumber(root)}px` });
    return rows;
  }

  get timestampRows(): Array<{ label: string; value: string }> {
    const date = this.parseTimestamp(this.timestampInput);
    if (!date) return [];
    const zone = this.timestampZone || undefined;
    let zoned = '';
    try {
      zoned = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false, timeZoneName: 'short',
      }).format(date);
    } catch {
      zoned = date.toString();
    }
    return [
      { label: 'Selected time zone', value: zoned },
      { label: 'Device local time', value: date.toLocaleString() },
      { label: 'ISO 8601 (UTC)', value: date.toISOString() },
      { label: 'Unix seconds', value: String(Math.floor(date.getTime() / 1000)) },
      { label: 'Unix milliseconds', value: String(date.getTime()) },
    ];
  }

  private parseTimestamp(text: string): Date | null {
    const raw = (text || '').trim();
    if (!raw) return null;
    if (/^-?\d+(\.\d+)?$/.test(raw)) {
      let num = Number(raw);
      if (Math.abs(num) < 1e11) num *= 1000;
      const d = new Date(num);
      return isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }

  // ---------- Custom formulas ----------

  addCustomSlot(): void {
    this.customError = '';
    const name = this.customName.trim() || `Slot ${this.customSlots.length + 1}`;
    const formula = this.customFormula.trim();
    if (!formula) { this.customError = 'Enter a formula, for example x*1.13 or 1:2.5.'; return; }
    const test = this.evaluateCustom(formula, 1);
    if (test === null) { this.customError = 'That formula could not be evaluated. Use x, numbers, and + - * / ^ ( ).'; return; }
    const slot: CustomSlot = {
      id: `slot-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name,
      inputLabel: this.customInputLabel.trim() || 'input',
      outputLabel: this.customOutputLabel.trim() || 'result',
      formula,
    };
    this.customSlots.push(slot);
    this.customInputs[slot.id] = 1;
    this.customName = '';
    this.customFormula = 'x*1.13';
    this.saveCustomSlots();
  }

  removeCustomSlot(id: string): void {
    this.customSlots = this.customSlots.filter((s) => s.id !== id);
    delete this.customInputs[id];
    this.saveCustomSlots();
  }

  customResult(slot: CustomSlot): string {
    const input = this.toNumber(this.customInputs[slot.id] ?? 0);
    if (input === null) return '—';
    const result = this.evaluateCustom(slot.formula, input);
    return result === null ? 'Error' : this.formatNumber(result);
  }

  private evaluateCustom(formula: string, x: number): number | null {
    const ratio = formula.match(/^\s*(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (ratio) {
      const a = Number(ratio[1]);
      if (!a) return null;
      return x * Number(ratio[2]) / a;
    }
    const expr = formula.replace(/\^/g, '**').replace(/\bx\b/gi, 'x');
    if (!/^[0-9xX+\-*/%().,\s*a-zA-Z]+$/.test(expr)) return null;
    try {
      const fn = new Function('x', 'Math', `"use strict"; return (${expr});`) as (x: number, m: Math) => number;
      const result = fn(x, Math);
      return Number.isFinite(result) ? result : null;
    } catch {
      return null;
    }
  }

  private saveCustomSlots(): void {
    try { localStorage.setItem('unit-converter-custom-v1', JSON.stringify(this.customSlots)); } catch { /* ignore */ }
  }

  // ---------- Quick input parser ----------

  private normalizeAlias(text: string): string {
    return text.toLowerCase().trim()
      .replace(/[°º]/g, '')
      .replace(/µ/g, 'u')
      .replace(/[·\s]/g, '')
      .replace(/³/g, '3').replace(/²/g, '2')
      .replace(/[()]/g, '');
  }

  private buildAliasIndex(): void {
    this.aliasIndex = {};
    // Kitchen first: common cooking amounts open the multi-output kitchen sheet.
    const kitchenAliases: Record<string, string> = {
      g: 'g', gram: 'g', grams: 'g', kg: 'kg', kilogram: 'kg', kgs: 'kg',
      oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
      ml: 'ml', milliliter: 'ml', millilitre: 'ml', l: 'l', liter: 'l', litre: 'l', liters: 'l', litres: 'l',
      cup: 'cup', cups: 'cup', tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
      tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', floz: 'floz', 'fl oz': 'floz',
    };
    for (const [alias, unit] of Object.entries(kitchenAliases)) {
      this.aliasIndex[this.normalizeAlias(alias)] = { category: 'kitchen', unit, kitchen: true };
    }
    // Then generic categories; explicit aliases such as f -> Fahrenheit and psi -> pressure win.
    for (const category of this.categories) {
      for (const unit of category.units) {
        const aliases = new Set<string>([unit.id, unit.symbol, unit.name, ...(unit.aliases ?? [])]);
        for (const alias of aliases) {
          const key = this.normalizeAlias(alias);
          if (!key) continue;
          if (category.id === 'temperature' || category.id === 'pressure' ||
              category.id === 'length' || category.id === 'mass' || category.id === 'volume' ||
              category.id === 'speed' || category.id === 'weight' || category.id !== 'clothing') {
            this.aliasIndex[key] = { category: category.id, unit: unit.id };
          }
        }
      }
    }
    // Ensure the requested examples map cleanly.
    this.aliasIndex['f'] = { category: 'temperature', unit: 'f' };
    this.aliasIndex['psi'] = { category: 'pressure', unit: 'psi' };
    this.aliasIndex['kmh'] = { category: 'speed', unit: 'kmh' };
    this.aliasIndex['km/h'] = { category: 'speed', unit: 'kmh' };
    this.aliasIndex['mph'] = { category: 'speed', unit: 'mph' };
    this.aliasIndex['knots'] = { category: 'speed', unit: 'knot' };
    for (const unit of this.currencyUnits) {
      this.aliasIndex[unit.id.toLowerCase()] = { category: 'currency', unit: unit.id };
    }
  }

  parseQuickInput(): void {
    const raw = (this.quickInput || '').trim();
    this.quickMessage = '';
    if (!raw) return;
    const match = raw.match(/^\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*([a-zA-Z°ºµμ/²³·\-]+)\s*$/);
    if (!match) {
      this.quickMessage = 'Try a number with a unit, like 250 g, 14.5 psi, or 72f.';
      return;
    }
    const value = Number(match[1]);
    const aliasRaw = match[2].trim();
    const key = this.normalizeAlias(aliasRaw);
    const hit = this.aliasIndex[key] ?? this.aliasIndex[key.replace(/s$/, '')];
    if (!hit) {
      this.quickMessage = `Unknown unit “${aliasRaw}”. Try g, oz, km, psi, f, mph, or BTC.`;
      return;
    }
    if (hit.kitchen) {
      this.activeCategory = 'kitchen';
      this.kitchenValue = value;
      this.kitchenFrom = hit.unit;
      this.quickMessage = `${raw} → kitchen sheet for ${this.activeIngredient.name}`;
      return;
    }
    this.activeCategory = hit.category;
    this.converterValue = value;
    this.converterFrom = hit.unit;
    const units = this.activeUnits;
    if (!units.some((u) => u.id === this.converterTo) || this.converterTo === this.converterFrom) {
      this.converterTo = units.find((u) => u.id !== this.converterFrom)?.id ?? units[0]?.id ?? '';
    }
    this.quickMessage = `${raw} → ${this.activeCategoryDef?.name ?? hit.category}`;
  }

  // ---------- Favorites ----------

  isPinned(category: string, from: string, to: string, ingredient?: string): boolean {
    return this.pinned.some((p) => p.category === category && p.from === from && p.to === to && (p.ingredient ?? '') === (ingredient ?? ''));
  }

  togglePin(category: string, from: string, to: string, ingredient?: string): void {
    if (this.isPinned(category, from, to, ingredient)) {
      this.pinned = this.pinned.filter((p) => !(p.category === category && p.from === from && p.to === to && (p.ingredient ?? '') === (ingredient ?? '')));
    } else {
      if (this.pinned.length >= 6) {
        this.quickMessage = 'Favorites are full (6). Remove one first.';
        return;
      }
      this.pinned.push({ category, from, to, ingredient });
    }
    this.savePinned();
  }

  pinCurrent(): void {
    if (this.activeCategory === 'custom' || this.activeCategory === 'tech') return;
    if (this.activeCategory === 'kitchen') {
      this.togglePin('kitchen', this.kitchenFrom, 'g', this.kitchenIngredient);
      return;
    }
    this.togglePin(this.activeCategory, this.converterFrom, this.converterTo);
  }

  removePinned(index: number): void {
    this.pinned.splice(index, 1);
    this.savePinned();
  }

  pinLabel(p: PinnedConversion): string {
    if (p.category === 'kitchen') {
      const ingredient = this.ingredients.find((i) => i.id === p.ingredient);
      const from = this.kitchenUnits.find((u) => u.id === p.from);
      return `${from?.symbol ?? p.from} ${ingredient?.name ?? ''} → g`;
    }
    return `${p.from.toUpperCase()} → ${p.to.toUpperCase()}`;
  }

  applyPinned(p: PinnedConversion): void {
    this.activeCategory = p.category;
    if (p.category === 'kitchen') {
      this.kitchenFrom = p.from;
      this.kitchenIngredient = p.ingredient || this.kitchenIngredient;
      return;
    }
    this.converterFrom = p.from;
    this.converterTo = p.to;
    if (this.activeCategory === 'currency') { /* units already loaded */ }
  }

  private savePinned(): void {
    try { localStorage.setItem('unit-converter-pinned-v1', JSON.stringify(this.pinned)); } catch { /* ignore */ }
  }

  // ---------- Theme / local state ----------

  toggleTheme(): void {
    this.amoled = !this.amoled;
    try { localStorage.setItem('unit-converter-amoled', this.amoled ? '1' : '0'); } catch { /* ignore */ }
  }

  private loadLocalState(): void {
    try {
      this.amoled = localStorage.getItem('unit-converter-amoled') === '1';
      const pinned = JSON.parse(localStorage.getItem('unit-converter-pinned-v1') || '[]');
      if (Array.isArray(pinned)) this.pinned = pinned.slice(0, 6);
      const slots = JSON.parse(localStorage.getItem('unit-converter-custom-v1') || '[]');
      if (Array.isArray(slots)) {
        this.customSlots = slots;
        for (const slot of this.customSlots) this.customInputs[slot.id] = this.customInputs[slot.id] ?? 1;
      }
    } catch { /* ignore */ }
    if (!this.customSlots.length) {
      this.customSlots = [
        { id: 'tip', name: 'Tip split', inputLabel: 'bill', outputLabel: 'total with 18% tip', formula: 'x*1.18' },
        { id: 'ratio', name: 'Ratio 1 : 2.5', inputLabel: 'part A', outputLabel: 'part B', formula: '1:2.5' },
      ];
      for (const slot of this.customSlots) this.customInputs[slot.id] = 1;
    }
    this.readCurrencyCache();
    this.buildAliasIndex();
  }

  // ---------- Formatting helpers ----------

  toNumber(value: number | string | null | undefined): number | null {
    if (value === null || value === undefined || value === '') return null;
    const num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
    return Number.isFinite(num) ? num : null;
  }

  formatNumber(value: number): string {
    if (!Number.isFinite(value)) return '—';
    if (value === 0) return '0';
    const abs = Math.abs(value);
    if (abs >= 1e12 || abs < 1e-6) return value.toExponential(4).replace(/\.?0+e/, 'e');
    const maximumFractionDigits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
    return new Intl.NumberFormat('en-US', { maximumFractionDigits, useGrouping: true }).format(value);
  }

  unitLabel(unitId: string): string {
    return this.activeUnits.find((u) => u.id === unitId)?.symbol ?? unitId.toUpperCase();
  }
}
