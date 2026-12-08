import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { WeatherIconKind } from '@residence-blue/shared';

@Component({
  selector: 'app-weather-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0' },
  template: `
    @switch (kind()) {
      @case ('sun') {
        @if (isDay()) {
          <svg
            [attr.class]="svgClass()"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            data-testid="weather-svg-sun-day"
          >
            <circle cx="24" cy="24" r="10" fill="#FACC15" />
            <g stroke="#FDE047" stroke-width="3" stroke-linecap="round">
              <line x1="24" y1="4" x2="24" y2="9" />
              <line x1="24" y1="39" x2="24" y2="44" />
              <line x1="4" y1="24" x2="9" y2="24" />
              <line x1="39" y1="24" x2="44" y2="24" />
              <line x1="9.86" y1="9.86" x2="13.4" y2="13.4" />
              <line x1="34.6" y1="34.6" x2="38.14" y2="38.14" />
              <line x1="38.14" y1="9.86" x2="34.6" y2="13.4" />
              <line x1="13.4" y1="34.6" x2="9.86" y2="38.14" />
            </g>
          </svg>
        } @else {
          <svg
            [attr.class]="svgClass()"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            data-testid="weather-svg-sun-night"
          >
            <path
              d="M31.5 34.5C23.5 34.5 17 28 17 20C17 15.8 18.8 12 21.7 9.4C14.7 10.6 9.5 16.7 9.5 24C9.5 32.3 16.2 39 24.5 39C30.4 39 35.5 35.6 38 30.6C36 33.1 33.9 34.5 31.5 34.5Z"
              fill="#FEF08A"
            />
            <circle cx="34" cy="14" r="2" fill="#FFFFFF" />
            <circle cx="39" cy="21" r="1.5" fill="#E2E8F0" />
          </svg>
        }
      }

      @case ('partly-cloudy') {
        @if (isDay()) {
          <svg
            [attr.class]="svgClass()"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            data-testid="weather-svg-partly-day"
          >
            <circle cx="17" cy="17" r="7" fill="#FACC15" />
            <g stroke="#FDE047" stroke-width="2.4" stroke-linecap="round">
              <line x1="17" y1="5" x2="17" y2="8" />
              <line x1="5" y1="17" x2="8" y2="17" />
              <line x1="8.5" y1="8.5" x2="10.7" y2="10.7" />
              <line x1="25.5" y1="8.5" x2="23.3" y2="10.7" />
            </g>
            <path
              d="M16 37H35C39 37 42 34 42 30.2C42 26.8 39.5 24 36.2 23.6C35 18.7 30.6 15.2 25.4 15.2C19.3 15.2 14.4 20.1 14.4 26.1C14.4 26.5 14.4 26.9 14.5 27.3C11.9 28 10 30.3 10 33C10 35.4 12.6 37 16 37Z"
              fill="#F8FAFC"
            />
          </svg>
        } @else {
          <svg
            [attr.class]="svgClass()"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            data-testid="weather-svg-partly-night"
          >
            <path
              d="M21 21C16.5 21 13 17.5 13 13C13 11 13.7 9.2 14.9 7.8C11 8.6 8 12 8 16C8 20.7 11.8 24.5 16.5 24.5C19.3 24.5 21.8 23.1 23.4 21C22.6 21 21.8 21 21 21Z"
              fill="#FEF08A"
            />
            <path
              d="M16 37H35C39 37 42 34 42 30.2C42 26.8 39.5 24 36.2 23.6C35 18.7 30.6 15.2 25.4 15.2C19.3 15.2 14.4 20.1 14.4 26.1C14.4 26.5 14.4 26.9 14.5 27.3C11.9 28 10 30.3 10 33C10 35.4 12.6 37 16 37Z"
              fill="#E2E8F0"
            />
          </svg>
        }
      }

      @case ('cloudy') {
        <svg
          [attr.class]="svgClass()"
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          [attr.data-testid]="isDay() ? 'weather-svg-cloudy-day' : 'weather-svg-cloudy-night'"
        >
          <path
            d="M13 36H36C40.1 36 43.5 32.7 43.5 28.6C43.5 24.9 40.7 21.8 37.1 21.3C35.8 15.8 30.9 11.8 25 11.8C18.1 11.8 12.6 17.3 12.6 24.1C12.6 24.6 12.6 25.1 12.7 25.6C9.6 26.4 7.5 29.1 7.5 32.2C7.5 34.4 9.9 36 13 36Z"
            [attr.fill]="isDay() ? '#F1F5F9' : '#CBD5E1'"
          />
          @if (!isDay()) {
            <circle cx="38" cy="11" r="1.6" fill="#FEF08A" />
          }
        </svg>
      }

      @case ('fog') {
        <svg
          [attr.class]="svgClass()"
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          [attr.data-testid]="isDay() ? 'weather-svg-fog-day' : 'weather-svg-fog-night'"
        >
          <path
            d="M14 25H35C38.5 25 41 22.3 41 19C41 16 38.7 13.6 35.8 13.2C34.5 9.1 30.7 6.2 26.2 6.2C20.7 6.2 16.2 10.6 16.2 16C16.2 16.4 16.2 16.8 16.3 17.2C13.6 17.8 11.6 20 11.6 22.7C11.6 24.1 12.6 25 14 25Z"
            [attr.fill]="isDay() ? '#E2E8F0' : '#CBD5E1'"
          />
          <g [attr.stroke]="isDay() ? '#F8FAFC' : '#E2E8F0'" stroke-width="3" stroke-linecap="round">
            <line x1="9" y1="30" x2="39" y2="30" />
            <line x1="12" y1="36" x2="36" y2="36" />
            <line x1="15" y1="42" x2="33" y2="42" />
          </g>
        </svg>
      }

      @case ('rain') {
        <svg
          [attr.class]="svgClass()"
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          [attr.data-testid]="isDay() ? 'weather-svg-rain-day' : 'weather-svg-rain-night'"
        >
          <path
            d="M13 28H35C38.8 28 42 24.9 42 21.1C42 17.7 39.4 14.9 36.1 14.5C34.8 9.6 30.3 6 24.9 6C18.6 6 13.4 11.1 13.4 17.4C13.4 17.8 13.4 18.2 13.5 18.6C10.5 19.3 8.5 21.9 8.5 24.8C8.5 26.7 10.4 28 13 28Z"
            [attr.fill]="isDay() ? '#F1F5F9' : '#CBD5E1'"
          />
          <g stroke="#7DD3FC" stroke-width="3" stroke-linecap="round">
            <line x1="17" y1="32" x2="14" y2="40" />
            <line x1="25" y1="32" x2="22" y2="40" />
            <line x1="33" y1="32" x2="30" y2="40" />
          </g>
        </svg>
      }

      @case ('storm') {
        <svg
          [attr.class]="svgClass()"
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          [attr.data-testid]="isDay() ? 'weather-svg-storm-day' : 'weather-svg-storm-night'"
        >
          <path
            d="M13 27H35C38.8 27 42 24 42 20.3C42 17 39.4 14.2 36.1 13.8C34.8 9 30.3 5.5 24.9 5.5C18.6 5.5 13.4 10.5 13.4 16.7C13.4 17.1 13.4 17.5 13.5 17.9C10.5 18.6 8.5 21.1 8.5 24C8.5 25.8 10.4 27 13 27Z"
            [attr.fill]="isDay() ? '#E2E8F0' : '#94A3B8'"
          />
          <path d="M26 26L20 35H25L22 44L32 33H26.5L30 26H26Z" fill="#FACC15" />
          <line x1="15" y1="32" x2="13" y2="39" stroke="#7DD3FC" stroke-width="2.5" stroke-linecap="round" />
        </svg>
      }
    }
  `,
})
export class WeatherIconComponent {
  readonly kind = input.required<WeatherIconKind>();
  readonly isDay = input<boolean>(true);
  readonly svgClass = input<string>('w-12 h-12 lg:w-14 lg:h-14');
}
