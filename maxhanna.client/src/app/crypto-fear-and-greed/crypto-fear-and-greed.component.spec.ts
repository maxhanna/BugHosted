import { provideRouter } from '@angular/router';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CryptoFearAndGreedComponent } from './crypto-fear-and-greed.component';

describe('CryptoFearAndGreedComponent', () => {
  let component: CryptoFearAndGreedComponent;
  let fixture: ComponentFixture<CryptoFearAndGreedComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CryptoFearAndGreedComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting(), provideRouter([])],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CryptoFearAndGreedComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
