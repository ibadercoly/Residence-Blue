import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  buildEvolutionCasePhrase,
  buildOccupancyByDayCasePhrase,
  buildPaymentsCasePhrase,
  buildRoomCategoryCasePhrase,
  buildSourcesCasePhrase,
  buildTopDishesCasePhrase,
  buildWeekdayCasePhrase,
  buildWeeklySalesCasePhrase,
  getAdditionalEvolutionInsights,
  getRapportsEvolutionTrendLabel,
  RAPPORTS_CHART_COPY,
  RapportsResponse,
} from '@residence-blue/shared';
import {
  buildDonutSegments,
  buildOccupancyBarsGeometry,
  buildRichEvolutionGeometry,
  buildStackedWeeksGeometry,
  buildWeekdayGeometry,
  formatPlainNumber,
  formatShortDateLabel,
} from './rapports-charts.util';
import { formatRapportsFcfa } from './rapports-formatting';
import { ThemeService } from '../../core/services/theme.service';

const DONUT_COLORS_LIGHT = ['#00666f', '#b45309', '#314865', '#0f766e', '#7c2d12'];
const DONUT_COLORS_DARK = ['#2dd4bf', '#f59e0b', '#93c5fd', '#5eead4', '#fb923c'];
const SOURCE_COLORS_LIGHT = ['#00666f', '#314865', '#b45309', '#047857', '#6d28d9', '#475569'];
const SOURCE_COLORS_DARK = ['#2dd4bf', '#93c5fd', '#fbbf24', '#6ee7b7', '#c4b5fd', '#94a3b8'];

@Component({
  selector: 'app-rapports-charts',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full min-w-0' },
  styles: [
    `
      .rb-charts-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 20px;
      }

      @media (min-width: 1024px) {
        .rb-charts-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .rb-chart-wide {
          grid-column: span 2 / span 2;
        }
      }

      .rb-chart-card {
        min-width: 0;
        background-color: rgb(var(--rb-surface-container-lowest, 255 255 255));
        border: 1px solid rgb(var(--rb-outline-variant, 189 201 202));
        border-radius: 16px;
        padding: 16px;
        box-shadow: 0 1px 4px rgba(10, 37, 64, 0.04);
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }

      @media (min-width: 768px) {
        .rb-chart-card {
          padding: 24px;
        }
      }

      .rb-chart-help {
        font-size: 12px;
        line-height: 1.45;
        font-weight: 600;
        color: rgb(var(--rb-on-surface-variant, 43 54 56));
      }

      .rb-chart-legend {
        font-size: 12px;
        line-height: 1.4;
        font-weight: 700;
        color: rgb(var(--rb-on-surface, 22 29 32));
      }

      .rb-chart-summary {
        margin-top: 14px;
        padding: 10px 14px;
        border-radius: 10px;
        background-color: var(--rb-chart-card-soft, #f3fafe);
        border: 1px solid var(--rb-chart-border-soft, #dce4e7);
        font-size: 16px;
        line-height: 1.5;
        font-weight: 700;
        color: rgb(var(--rb-on-surface, 22 29 32));
      }

      .rb-explain-box {
        margin-top: 16px;
        padding: 14px 16px;
        border-radius: 12px;
        background-color: var(--rb-chart-card-soft, #f3fafe);
        border: 1px solid var(--rb-chart-border, #b8cfd3);
        color: rgb(var(--rb-on-surface, 22 29 32));
        font-size: 16px;
        line-height: 1.5;
      }

      .rb-explain-box-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 15px;
        font-weight: 800;
        color: var(--rb-chart-accent-strong, #004f56);
        margin-bottom: 8px;
      }

      .rb-explain-case {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--rb-chart-border-soft, #cfe0e3);
        font-size: 16px;
        font-weight: 700;
        color: var(--rb-chart-accent-strong, #004f56);
      }

      .rb-tooltip-pill {
        min-height: 30px;
        padding: 6px 12px;
        border-radius: 8px;
        background-color: var(--rb-chart-card-pill, #eef5f9);
        border: 1px solid var(--rb-chart-border, #8fa3a6);
        color: rgb(var(--rb-on-surface, 22 29 32));
        font-size: 12px;
        font-weight: 700;
        line-height: 1.35;
      }

      .rb-svg-host {
        position: relative;
        width: 100%;
        min-width: 0;
        overflow: hidden;
      }

      .rb-evo-tooltip {
        position: absolute;
        z-index: 10;
        pointer-events: none;
        width: 248px;
        max-width: calc(100% - 16px);
        padding: 10px 12px;
        border-radius: 10px;
        background-color: rgb(var(--rb-surface-container-lowest, 255 255 255));
        border: 1.5px solid var(--rb-chart-accent-strong, #004f56);
        box-shadow: 0 6px 18px rgba(10, 37, 64, 0.24);
        color: rgb(var(--rb-on-surface, 22 29 32));
        font-size: 12px;
        line-height: 1.4;
      }

      .rb-evo-insights {
        margin-top: 16px;
        padding: 14px 16px;
        border-radius: 12px;
        background-color: var(--rb-chart-card-soft, #f3fafe);
        border: 1px solid var(--rb-chart-border-soft, #dce4e7);
      }

      .rb-evo-alert {
        margin-top: 8px;
        padding: 10px 12px;
        border-radius: 10px;
        background-color: var(--rb-chart-alert-bg, #fff7ed);
        border: 1.5px solid var(--rb-chart-alert-border, #d97706);
        color: var(--rb-chart-alert-text, #7c2d12);
        font-weight: 700;
      }

      .rb-chart-svg {
        display: block;
        max-width: 100%;
      }

      .rb-chart-svg text {
        font-family: Manrope, sans-serif;
        font-size: 12px;
        font-weight: 700;
        fill: var(--rb-chart-ink, #161d20);
      }

      .rb-chart-svg text.rb-axis-label {
        fill: var(--rb-chart-axis-text, #2b3638);
        font-weight: 700;
      }

      .rb-chart-svg text.rb-value-label {
        font-size: 12px;
        font-weight: 800;
        fill: var(--rb-chart-ink, #161d20);
      }

      .rb-chart-svg text.rb-star-label {
        font-size: 14px;
        font-weight: 800;
        fill: var(--rb-chart-warn, #604100);
      }

      .rb-chart-svg text.rb-avg-label {
        font-size: 12px;
        font-weight: 800;
        fill: var(--rb-chart-danger, #93000a);
      }

      @media (min-width: 768px) {
        .rb-chart-help,
        .rb-chart-legend,
        .rb-chart-summary,
        .rb-tooltip-pill {
          font-size: 14px;
        }

        .rb-chart-svg text {
          font-size: 14px;
        }

        .rb-chart-svg text.rb-value-label {
          font-size: 14px;
        }

        .rb-chart-svg text.rb-star-label {
          font-size: 16px;
        }

        .rb-chart-svg text.rb-avg-label {
          font-size: 14px;
        }
      }
    `,
  ],
  template: `
    @if (reportSignal(); as rep) {
      <section
        aria-label="Diagrammes d'analyse"
        data-testid="rapports-charts-grid"
        class="rb-charts-grid mb-6"
      >
        <!-- a) Évolution du chiffre d'affaires (PLEINE LARGEUR — Barres + Courbe monotone + Ce que dit ce graphique) -->
        @if (rep.evolution; as evo) {
          @if (evolutionGeo(); as geo) {
            <article
              data-testid="chart-revenue-evolution"
              class="rb-chart-card rb-chart-wide"
            >
              <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <span class="material-symbols-outlined text-[22px] text-[#004f56]" aria-hidden="true">show_chart</span>
                    <h2 class="text-lg font-extrabold text-[#161d20]">Évolution du chiffre d'affaires</h2>
                  </div>
                  <p class="rb-chart-help mt-1">
                    {{
                      evo.granularity === 'day'
                        ? 'Ventes quotidiennes avant les taxes (barres) et direction générale sur 7 jours (ligne verte).'
                        : evo.granularity === 'week'
                          ? 'Ventes par semaine avant les taxes sur 3 mois (barres et ligne verte).'
                          : 'Ventes par mois avant les taxes sur 12 mois (barres et ligne verte).'
                    }}
                  </p>
                </div>

                <!-- Carte Meilleur jour -->
                <div
                  data-testid="card-best-day"
                  class="rounded-xl border border-[#00666f] bg-[#e6f3f4] px-4 py-2.5 text-left shrink-0"
                >
                  <div class="flex items-center gap-1.5 text-xs md:text-sm font-extrabold uppercase tracking-wider text-[#004f56]">
                    <span aria-hidden="true">&#9733;</span>
                    <span>{{ evo.granularity === 'day' ? 'Meilleur jour' : 'Meilleure période' }}</span>
                  </div>
                  <div class="mt-0.5 text-base font-extrabold text-[#161d20]" data-testid="best-day-amount">
                    {{ fcfa(evo.bestPoint.amountFcfa) }}
                  </div>
                  <div class="text-sm font-bold text-[#004f56]" data-testid="best-day-label">
                    {{ cleanDate(evo.bestPoint.label) }}
                  </div>
                </div>
              </div>

              <!-- Légende juste sous le titre -->
              <div class="rb-chart-legend mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span class="inline-flex items-center gap-2 text-[#161d20]">
                  <span class="h-3.5 w-3.5 rounded-sm opacity-80" [style.background-color]="barWarmFill()"></span>
                  <span>Ventes réelles</span>
                </span>
                <span class="inline-flex items-center gap-2 text-[#004f56]" data-testid="legend-trend-label">
                  <span class="inline-block h-1 w-5 rounded" [style.background-color]="trendStroke()"></span>
                  <span>{{ evoTrendLabel() }}</span>
                </span>
                @if (comparePrevious && geo.prevPath) {
                  <span class="inline-flex items-center gap-2 text-[#2b3638]" data-testid="legend-previous-dashed">
                    <span class="inline-block h-0 w-5 border-t-2 border-dashed" [style.border-color]="prevStroke()"></span>
                    <span>Période précédente</span>
                  </span>
                }
                <span class="inline-flex items-center gap-2 text-[#93000a]">
                  <span class="inline-block h-0 w-5 border-t-2 border-dashed" [style.border-color]="avgStroke()"></span>
                  <span>Moyenne</span>
                </span>
                <span class="inline-flex items-center gap-1 text-[#604100]">
                  <span aria-hidden="true">&#9733;</span>
                  <span>3 sommets</span>
                </span>
                <span class="inline-flex items-center gap-1 text-[#93000a]">
                  <span aria-hidden="true">&#9660;</span>
                  <span>Plus bas : {{ cleanDate(evo.lowestPoint.label) }} ({{ fcfa(evo.lowestPoint.amountFcfa) }})</span>
                </span>
              </div>

              <div class="rb-svg-host mt-3" data-testid="evolution-svg-host">
                <svg
                  class="rb-chart-svg"
                  [attr.width]="geo.width"
                  [attr.height]="geo.height"
                  [attr.viewBox]="'0 0 ' + geo.width + ' ' + geo.height"
                  role="img"
                  [attr.aria-label]="'Évolution du chiffre d affaires : meilleur point ' + cleanDate(evo.bestPoint.label) + ' à ' + fcfa(evo.bestPoint.amountFcfa)"
                  [attr.aria-describedby]="showExplanations ? 'explain-chart-revenue-evolution' : null"
                >
                  <defs>
                    <linearGradient id="rbRapportsArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" [attr.stop-color]="trendStroke()" stop-opacity="0.22"></stop>
                      <stop offset="100%" [attr.stop-color]="trendStroke()" stop-opacity="0.02"></stop>
                    </linearGradient>
                  </defs>

                  <rect
                    data-testid="plot-area-revenue-evolution"
                    [attr.x]="geo.padLeft"
                    [attr.y]="geo.padTop"
                    [attr.width]="geo.plotW"
                    [attr.height]="geo.plotH"
                    fill="transparent"
                  ></rect>

                  <!-- Grille horizontale -->
                  @for (yt of geo.yTicks; track yt.value) {
                    <line
                      [attr.x1]="geo.padLeft"
                      [attr.x2]="geo.plotRight"
                      [attr.y1]="yt.y"
                      [attr.y2]="yt.y"
                      [attr.stroke]="gridStroke()"
                      stroke-dasharray="4 4"
                      stroke-width="1"
                    ></line>
                    <text
                      class="rb-axis-label"
                      [attr.x]="geo.padLeft - 10"
                      [attr.y]="yt.y + 5"
                      text-anchor="end"
                    >
                      {{ yt.label }}
                    </text>
                  }

                  <!-- Dégradé sous la courbe de tendance monotone -->
                  <path
                    [attr.d]="geo.trendAreaPath"
                    fill="url(#rbRapportsArea)"
                    data-testid="svg-trend-area"
                  ></path>

                  <!-- Barres : chiffre d'affaires réel en couleur chaude -->
                  @for (b of geo.bars; track b.key; let i = $index) {
                    <g
                      [attr.data-testid]="'evo-bar-' + i"
                      tabindex="0"
                      role="button"
                      [attr.aria-label]="b.fullDateLabel + ' : total ' + fcfa(b.amountFcfa) + ', hébergement ' + fcfa(b.accommodationFcfa) + ', restaurant et bar ' + fcfa(b.restaurantFcfa) + ', autres ' + fcfa(b.otherFcfa)"
                      (mouseenter)="hoveredEvo.set(b)"
                      (focus)="hoveredEvo.set(b)"
                      (click)="selectedEvo.set(b)"
                      (keydown.enter)="selectedEvo.set(b)"
                      (keydown.space)="$event.preventDefault(); selectedEvo.set(b)"
                      (mouseleave)="hoveredEvo.set(null)"
                      (blur)="hoveredEvo.set(null)"
                      style="cursor: pointer"
                    >
                      <title>{{ b.fullDateLabel }} — Total : {{ fcfa(b.amountFcfa) }} | Hébergement : {{ fcfa(b.accommodationFcfa) }} | Restaurant et bar : {{ fcfa(b.restaurantFcfa) }} | Autres : {{ fcfa(b.otherFcfa) }}</title>
                      <!-- Zone cliquable/survolable sur toute la colonne -->
                      <rect
                        [attr.x]="b.x"
                        [attr.y]="geo.padTop"
                        [attr.width]="b.barW"
                        [attr.height]="geo.plotH"
                        fill="transparent"
                      ></rect>
                      @if (b.barH > 0) {
                        <rect
                          [attr.x]="b.x"
                          [attr.y]="b.barY"
                          [attr.width]="b.barW"
                          [attr.height]="b.barH"
                          [attr.fill]="barWarmFill()"
                          fill-opacity="0.78"
                          rx="4"
                        ></rect>
                      }
                      @if (b.showBarValue) {
                        <text
                          class="rb-value-label"
                          [attr.x]="b.cx"
                          [attr.y]="b.barY - 8"
                          text-anchor="middle"
                        >
                          {{ b.barValueLabel }}
                        </text>
                      }
                    </g>
                  }

                  <!-- Période précédente en pointillé -->
                  @if (comparePrevious && geo.prevPath) {
                    <path
                      [attr.d]="geo.prevPath"
                      fill="none"
                      [attr.stroke]="prevStroke()"
                      stroke-width="2.5"
                      stroke-dasharray="6 5"
                      data-testid="svg-previous-dashed-line"
                    ></path>
                  }

                  <!-- Courbe de tendance monotone par-dessus -->
                  <path
                    [attr.d]="geo.trendPath"
                    fill="none"
                    [attr.stroke]="trendStroke()"
                    stroke-width="3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    data-testid="svg-trend-monotone-line"
                  ></path>

                  <!-- Ligne de moyenne en pointillé + étiquette à droite hors des barres -->
                  <line
                    [attr.x1]="geo.padLeft"
                    [attr.x2]="geo.plotRight"
                    [attr.y1]="geo.avgY"
                    [attr.y2]="geo.avgY"
                    [attr.stroke]="avgStroke()"
                    stroke-width="2"
                    stroke-dasharray="6 4"
                  ></line>
                  <text
                    class="rb-avg-label"
                    data-testid="evolution-avg-label"
                    [attr.x]="geo.plotRight + 8"
                    [attr.y]="geo.avgY + 5"
                    text-anchor="start"
                  >
                    {{ geo.avgLabel }}
                  </text>

                  <!-- Repères : 3 plus hauts (étoile) et plus bas (triangle) -->
                  @for (b of geo.bars; track b.key) {
                    @if (b.isTop) {
                      <text
                        class="rb-star-label"
                        [attr.x]="b.cx"
                        [attr.y]="Math.max(geo.padTop + 14, b.barY - (b.showBarValue ? 24 : 10))"
                        text-anchor="middle"
                      >
                        &#9733;
                      </text>
                    }
                    @if (b.isLowest && !b.isTop) {
                      <text
                        class="rb-avg-label"
                        [attr.x]="b.cx"
                        [attr.y]="Math.min(geo.baseY - 6, b.barY - 8)"
                        text-anchor="middle"
                      >
                        &#9660;
                      </text>
                    }
                  }

                  <!-- Plus forte hausse et plus forte baisse -->
                  @if (geo.increaseMarker; as inc) {
                    <text
                      data-testid="marker-biggest-increase"
                      [attr.x]="inc.x"
                      [attr.y]="inc.y"
                      text-anchor="middle"
                      [attr.fill]="incTextFill()"
                    >
                      &#9650; {{ inc.label }}
                    </text>
                  }
                  @if (geo.decreaseMarker; as dec) {
                    <text
                      data-testid="marker-biggest-decrease"
                      [attr.x]="dec.x"
                      [attr.y]="dec.y"
                      text-anchor="middle"
                      [attr.fill]="avgStroke()"
                    >
                      &#9660; {{ dec.label }}
                    </text>
                  }

                  <!-- Axe X -->
                  <line
                    [attr.x1]="geo.padLeft"
                    [attr.x2]="geo.plotRight"
                    [attr.y1]="geo.baseY"
                    [attr.y2]="geo.baseY"
                    [attr.stroke]="axisStroke()"
                    stroke-width="1.5"
                  ></line>

                  @for (xt of geo.xTicks; track xt.x) {
                    <text
                      class="rb-axis-label"
                      [attr.x]="xt.x"
                      [attr.y]="geo.baseY + 24"
                      text-anchor="middle"
                    >
                      {{ xt.label }}
                    </text>
                  }
                </svg>

                <!-- Infobulle toujours à l'intérieur du diagramme -->
                @if (activeEvoTooltip(); as tip) {
                  <div
                    class="rb-evo-tooltip"
                    data-testid="tooltip-evolution"
                    [style.left.px]="tip.left"
                    [style.top.px]="tip.top"
                  >
                    <div class="font-extrabold text-[#004f56] capitalize">{{ tip.bar.fullDateLabel }}</div>
                    <div class="mt-1 font-extrabold text-[#161d20]">Total : {{ fcfa(tip.bar.amountFcfa) }}</div>
                    <div class="mt-1 space-y-0.5 text-xs font-semibold text-[#2b3638]">
                      <div>Hébergement : {{ fcfa(tip.bar.accommodationFcfa) }}</div>
                      <div>Restaurant et bar : {{ fcfa(tip.bar.restaurantFcfa) }}</div>
                      <div>Autres : {{ fcfa(tip.bar.otherFcfa) }}</div>
                    </div>
                  </div>
                }
              </div>

              <!-- Liste explicite des 3 plus hauts jours (étoiles) -->
              <div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3" data-testid="top-3-points">
                @for (tp of evo.topPoints; track tp.key) {
                  <div class="rounded-lg border border-[#dce4e7] bg-[#f3fafe] px-3 py-2 text-xs md:text-sm">
                    <span class="font-extrabold text-[#604100]">&#9733; #{{ tp.rank }} &bull; {{ cleanDate(tp.label) }}</span>
                    <div class="mt-0.5 font-extrabold text-[#161d20]">{{ fcfa(tp.amountFcfa) }}</div>
                  </div>
                }
              </div>

              @if (showExplanations) {
                <div
                  id="explain-chart-revenue-evolution"
                  data-testid="explain-chart-revenue-evolution"
                  role="note"
                  class="rb-explain-box"
                >
                  <div class="rb-explain-box-title">
                    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                    <span>Comment lire ce graphique</span>
                  </div>
                  <p><strong>Ce que vous voyez :</strong> {{ chartCopy.evolution.voir }}</p>
                  <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.evolution.lire }}</p>
                  @if (chartCopy.evolution.aSavoir) {
                    <p class="mt-1"><strong>À savoir :</strong> {{ chartCopy.evolution.aSavoir }}</p>
                  }
                  @if (evolutionCasePhrase(); as evoCase) {
                    <p class="rb-explain-case" data-testid="summary-revenue-evolution">
                      Dans votre cas : {{ evoCase }}
                    </p>
                  }
                </div>
              }

              <!-- « Ce que dit ce graphique » : phrases calculées côté serveur sans répéter le meilleur jour -->
              @if (additionalEvolutionInsights().length) {
                <div class="rb-evo-insights" data-testid="evolution-insights">
                  <h3 class="text-sm md:text-base font-extrabold text-[#004f56]">
                    Ce que dit ce graphique
                  </h3>
                  <ul class="mt-2 space-y-1.5 text-sm md:text-base font-semibold text-[#161d20]">
                    @for (ins of additionalEvolutionInsights(); track ins.type) {
                      @if (ins.isAlert) {
                        <li class="rb-evo-alert list-none" data-testid="evolution-alert-box">
                          <span class="text-[#93000a] font-extrabold" aria-hidden="true">&#9660;</span>
                          {{ ins.text }}
                        </li>
                      } @else {
                        <li class="flex items-start gap-2">
                          @if (ins.direction === 'up') {
                            <span class="font-extrabold text-[#047857] shrink-0" aria-hidden="true">&#9650;</span>
                          } @else if (ins.direction === 'down') {
                            <span class="font-extrabold text-[#93000a] shrink-0" aria-hidden="true">&#9660;</span>
                          } @else {
                            <span class="font-extrabold text-[#004f56] shrink-0" aria-hidden="true">&bull;</span>
                          }
                          <span>{{ ins.text }}</span>
                        </li>
                      }
                    }
                  </ul>
                </div>
              }
            </article>
          }
        }

        <!-- b) Ventes par type et par semaine (PLEINE LARGEUR) -->
        @if (rep.salesByTypeByWeek; as weeks) {
          @if (stackedWeeksGeo(); as geo) {
            <article data-testid="chart-sales-by-week" class="rb-chart-card rb-chart-wide">
              <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 class="text-lg font-extrabold text-[#161d20]">Ventes par type et par semaine</h2>
                  <p class="rb-chart-help mt-1">
                    Ventes par semaine entre chambres, restaurant et bar, et autres prestations.
                  </p>
                </div>
                @if (activeWeek(); as hw) {
                  <div class="rb-tooltip-pill" data-testid="tooltip-week">
                    {{ hw.summaryLabel }} : {{ fcfa(hw.total) }} — Hébergement : {{ fcfa(hw.heb) }} | Restaurant et bar : {{ fcfa(hw.rest) }} | Autres : {{ fcfa(hw.other) }}
                  </div>
                }
              </div>

              <div class="rb-chart-legend mt-3 flex flex-wrap gap-4">
                <span class="inline-flex items-center gap-2">
                  <span class="h-3.5 w-3.5 rounded-sm" [style.background-color]="barTealFill()"></span>
                  <span>Hébergement</span>
                </span>
                <span class="inline-flex items-center gap-2">
                  <span class="h-3.5 w-3.5 rounded-sm border" [style.background-color]="barWarmFill()" [style.border-color]="bestDayFill()"></span>
                  <span>Restaurant et bar</span>
                </span>
                <span class="inline-flex items-center gap-2">
                  <span class="h-3.5 w-3.5 rounded-sm border" [style.background-color]="prevStroke()" [style.border-color]="prevStroke()"></span>
                  <span>Autres</span>
                </span>
              </div>

              <div class="rb-svg-host mt-3">
                <svg
                  class="rb-chart-svg"
                  [attr.width]="geo.width"
                  [attr.height]="geo.height"
                  [attr.viewBox]="'0 0 ' + geo.width + ' ' + geo.height"
                  role="img"
                  aria-label="Ventes hebdomadaires empilées par type : hébergement, restaurant et bar, autres"
                  [attr.aria-describedby]="showExplanations ? 'explain-chart-sales-by-week' : null"
                >
                  <defs>
                    <pattern id="rbPatternResto" width="6" height="6" patternUnits="userSpaceOnUse">
                      <rect width="6" height="6" [attr.fill]="barWarmFill()"></rect>
                      <circle cx="2" cy="2" r="1" fill="#ffffff" fill-opacity="0.45"></circle>
                    </pattern>
                    <pattern id="rbPatternOther" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <rect width="6" height="6" [attr.fill]="prevStroke()"></rect>
                      <line x1="0" y1="0" x2="0" y2="6" stroke="#ffffff" stroke-opacity="0.4" stroke-width="2"></line>
                    </pattern>
                  </defs>

                  <rect
                    data-testid="plot-area-sales-by-week"
                    [attr.x]="geo.padLeft"
                    [attr.y]="geo.padTop"
                    [attr.width]="geo.plotW"
                    [attr.height]="geo.plotH"
                    fill="transparent"
                  ></rect>

                  @for (yt of geo.yTicks; track yt.value) {
                    <line
                      [attr.x1]="geo.padLeft"
                      [attr.x2]="geo.width - geo.padRight"
                      [attr.y1]="yt.y"
                      [attr.y2]="yt.y"
                      [attr.stroke]="gridStroke()"
                      stroke-dasharray="4 4"
                      stroke-width="1"
                    ></line>
                    <text
                      class="rb-axis-label"
                      [attr.x]="geo.padLeft - 10"
                      [attr.y]="yt.y + 5"
                      text-anchor="end"
                    >
                      {{ yt.label }}
                    </text>
                  }

                  @for (b of geo.bars; track b.weekKey; let i = $index) {
                    <g
                      tabindex="0"
                      [attr.aria-label]="b.summaryLabel + ' : Total ' + fcfa(b.total) + ', hébergement ' + fcfa(b.heb) + ', restaurant et bar ' + fcfa(b.rest) + ', autres ' + fcfa(b.other)"
                      (mouseenter)="hoveredWeek.set(b)"
                      (focus)="hoveredWeek.set(b)"
                      (click)="selectedWeek.set(b)"
                      (mouseleave)="hoveredWeek.set(null)"
                      (blur)="hoveredWeek.set(null)"
                      style="cursor: pointer"
                    >
                      <title>{{ b.summaryLabel }} — Hébergement : {{ fcfa(b.heb) }} | Restaurant et bar : {{ fcfa(b.rest) }} | Autres : {{ fcfa(b.other) }}</title>
                      @if (b.hHeb > 0) {
                        <rect [attr.x]="b.x" [attr.y]="b.yHeb" [attr.width]="b.barW" [attr.height]="b.hHeb" [attr.fill]="barTealFill()" rx="4"></rect>
                      }
                      @if (b.hRest > 0) {
                        <rect [attr.x]="b.x" [attr.y]="b.yRest" [attr.width]="b.barW" [attr.height]="b.hRest" fill="url(#rbPatternResto)" rx="2"></rect>
                      }
                      @if (b.hOther > 0) {
                        <rect [attr.x]="b.x" [attr.y]="b.yOther" [attr.width]="b.barW" [attr.height]="b.hOther" fill="url(#rbPatternOther)" rx="4"></rect>
                      }
                      @if (b.showValue) {
                        <text
                          class="rb-value-label"
                          [attr.x]="b.x + b.barW / 2"
                          [attr.y]="b.topY - 8"
                          text-anchor="middle"
                        >
                          {{ b.valueLabel }}
                        </text>
                      }
                      @if (geo.tickIndices.has(i)) {
                        <text
                          class="rb-axis-label"
                          [attr.x]="b.x + b.barW / 2"
                          [attr.y]="geo.baseY + 24"
                          text-anchor="middle"
                        >
                          {{ b.shortLabel }}
                        </text>
                      }
                    </g>
                  }

                  <line
                    [attr.x1]="geo.padLeft"
                    [attr.x2]="geo.width - geo.padRight"
                    [attr.y1]="geo.baseY"
                    [attr.y2]="geo.baseY"
                    [attr.stroke]="axisStroke()"
                    stroke-width="1.5"
                  ></line>
                </svg>
              </div>

              @if (showExplanations) {
                <div
                  id="explain-chart-sales-by-week"
                  data-testid="explain-chart-sales-by-week"
                  role="note"
                  class="rb-explain-box"
                >
                  <div class="rb-explain-box-title">
                    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                    <span>Comment lire ce graphique</span>
                  </div>
                  <p><strong>Ce que vous voyez :</strong> {{ chartCopy.salesByWeek.voir }}</p>
                  <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.salesByWeek.lire }}</p>
                  @if (stackedWeeksSummary(); as summary) {
                    <p class="rb-explain-case" data-testid="summary-sales-by-week">
                      Dans votre cas : {{ summary }}
                    </p>
                  }
                </div>
              }
            </article>
          }
        }

        <!-- c) Chambres occupées par jour (PLEINE LARGEUR) -->
        @if (rep.occupancyByDay; as occ) {
          @if (occupancyGeo(); as geo) {
            <article data-testid="chart-occupancy-by-day" class="rb-chart-card rb-chart-wide">
              <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 class="text-lg font-extrabold text-[#161d20]">Chambres occupées par jour</h2>
                  <p class="rb-chart-help mt-1 text-[#004f56]" data-testid="occupancy-help-text">
                    {{ occupancyHelpText() }}
                  </p>
                </div>
                @if (activeOcc(); as ao) {
                  <div class="rb-tooltip-pill" data-testid="tooltip-occupancy">
                    {{ ao.cleanLabel }} : {{ ao.occupiedRooms }} {{ ao.occupiedRooms === 1 ? 'chambre' : 'chambres' }} sur {{ ao.activeRooms }}
                  </div>
                }
              </div>

              <div class="rb-chart-legend mt-3 flex flex-wrap gap-4">
                <span class="inline-flex items-center gap-2">
                  <span class="h-3.5 w-3.5 rounded-sm" [style.background-color]="barTealFill()"></span>
                  <span>Chambres occupées</span>
                </span>
                <span class="inline-flex items-center gap-2 text-[#93000a]">
                  <span class="inline-block h-0 w-5 border-t-2 border-dashed" [style.border-color]="avgStroke()"></span>
                  <span>Moyenne sur la période</span>
                </span>
              </div>

              <div class="rb-svg-host mt-3">
                <svg
                  class="rb-chart-svg"
                  [attr.width]="geo.width"
                  [attr.height]="geo.height"
                  [attr.viewBox]="'0 0 ' + geo.width + ' ' + geo.height"
                  role="img"
                  [attr.aria-label]="'Chambres occupées par jour : ' + occupancyHelpText()"
                  [attr.aria-describedby]="showExplanations ? 'explain-chart-occupancy-by-day' : null"
                >
                  <rect
                    data-testid="plot-area-occupancy-by-day"
                    [attr.x]="geo.padLeft"
                    [attr.y]="geo.padTop"
                    [attr.width]="geo.plotW"
                    [attr.height]="geo.plotH"
                    fill="transparent"
                  ></rect>

                  @for (yt of geo.yTicks; track yt.value) {
                    <line
                      [attr.x1]="geo.padLeft"
                      [attr.x2]="geo.plotRight"
                      [attr.y1]="yt.y"
                      [attr.y2]="yt.y"
                      [attr.stroke]="gridStroke()"
                      stroke-dasharray="4 4"
                      stroke-width="1"
                    ></line>
                    <text
                      class="rb-axis-label"
                      [attr.x]="geo.padLeft - 10"
                      [attr.y]="yt.y + 5"
                      text-anchor="end"
                    >
                      {{ yt.label }}
                    </text>
                  }

                  @for (b of geo.bars; track b.dateIso; let i = $index) {
                    <g
                      tabindex="0"
                      [attr.aria-label]="b.cleanLabel + ' : ' + b.occupiedRooms + ' chambres sur ' + b.activeRooms"
                      (mouseenter)="hoveredOcc.set(b)"
                      (focus)="hoveredOcc.set(b)"
                      (click)="selectedOcc.set(b)"
                      (mouseleave)="hoveredOcc.set(null)"
                      (blur)="hoveredOcc.set(null)"
                      style="cursor: pointer"
                    >
                      <title>{{ b.cleanLabel }} : {{ b.occupiedRooms }} {{ b.occupiedRooms === 1 ? 'chambre' : 'chambres' }} sur {{ b.activeRooms }}</title>
                      <rect
                        [attr.x]="b.x"
                        [attr.y]="b.y"
                        [attr.width]="b.barW"
                        [attr.height]="b.h"
                        [attr.fill]="barTealFill()"
                        rx="4"
                      ></rect>
                      @if (b.showValue) {
                        <text
                          class="rb-value-label"
                          [attr.x]="b.x + b.barW / 2"
                          [attr.y]="b.y - 8"
                          text-anchor="middle"
                        >
                          {{ b.occupiedRooms }}
                        </text>
                      }
                      @if (geo.tickIndices.has(i)) {
                        <text
                          class="rb-axis-label"
                          [attr.x]="b.x + b.barW / 2"
                          [attr.y]="geo.baseY + 24"
                          text-anchor="middle"
                        >
                          {{ b.cleanLabel }}
                        </text>
                      }
                    </g>
                  }

                  <!-- Ligne moyenne en pointillé, étiquette placée à droite hors des barres -->
                  <line
                    [attr.x1]="geo.padLeft"
                    [attr.x2]="geo.plotRight"
                    [attr.y1]="geo.avgY"
                    [attr.y2]="geo.avgY"
                    [attr.stroke]="avgStroke()"
                    stroke-width="2"
                    stroke-dasharray="6 4"
                  ></line>
                  <text
                    class="rb-avg-label"
                    data-testid="occupancy-avg-label"
                    [attr.x]="geo.plotRight + 8"
                    [attr.y]="geo.avgY + 5"
                    text-anchor="start"
                  >
                    Moy. {{ roundedAvgRooms() }} ch.
                  </text>

                  <line
                    [attr.x1]="geo.padLeft"
                    [attr.x2]="geo.plotRight"
                    [attr.y1]="geo.baseY"
                    [attr.y2]="geo.baseY"
                    stroke="#4a585a"
                    stroke-width="1.5"
                  ></line>
                </svg>
              </div>

              @if (showExplanations) {
                <div
                  id="explain-chart-occupancy-by-day"
                  data-testid="explain-chart-occupancy-by-day"
                  role="note"
                  class="rb-explain-box"
                >
                  <div class="rb-explain-box-title">
                    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                    <span>Comment lire ce graphique</span>
                  </div>
                  <p><strong>Ce que vous voyez :</strong> {{ chartCopy.occupancyByDay.voir }}</p>
                  <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.occupancyByDay.lire }}</p>
                  @if (occupancySummary(); as summary) {
                    <p class="rb-explain-case" data-testid="summary-occupancy-by-day">
                      Dans votre cas : {{ summary }}
                    </p>
                  }
                </div>
              }
            </article>
          }
        }

        <!-- g) Jours de la semaine (PLEINE LARGEUR) -->
        @if (rep.weekdayAverages; as weekdays) {
          @if (weekdayGeo(); as geo) {
            <article data-testid="chart-weekday-averages" class="rb-chart-card rb-chart-wide">
              <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 class="text-lg font-extrabold text-[#161d20]">Jours de la semaine</h2>
                  <p class="rb-chart-help mt-1">
                    Moyenne des ventes avant les taxes par jour de la semaine sur la période.
                  </p>
                </div>
                @if (hoveredWeekday(); as hwd) {
                  <div class="rb-tooltip-pill" data-testid="tooltip-weekday">
                    {{ hwd.label }} : {{ fcfa(hwd.averageFcfa) }} / jour
                  </div>
                }
              </div>

              <div class="rb-chart-legend mt-3 flex flex-wrap gap-4">
                <span class="inline-flex items-center gap-2">
                  <span class="h-3.5 w-3.5 rounded-sm" [style.background-color]="barTealFill()"></span>
                  <span>Moyenne habituelle</span>
                </span>
                <span class="inline-flex items-center gap-2 text-[#604100]">
                  <span class="h-3.5 w-3.5 rounded-sm" [style.background-color]="bestDayFill()"></span>
                  <span>Jour le plus rentable</span>
                </span>
              </div>

              <div class="rb-svg-host mt-3">
                <svg
                  class="rb-chart-svg"
                  [attr.width]="geo.width"
                  [attr.height]="geo.height"
                  [attr.viewBox]="'0 0 ' + geo.width + ' ' + geo.height"
                  role="img"
                  aria-label="Moyenne des ventes avant les taxes par jour de la semaine du lundi au dimanche"
                  [attr.aria-describedby]="showExplanations ? 'explain-chart-weekday-averages' : null"
                >
                  <rect
                    data-testid="plot-area-weekday-averages"
                    [attr.x]="geo.padLeft"
                    [attr.y]="geo.padTop"
                    [attr.width]="geo.plotW"
                    [attr.height]="geo.plotH"
                    fill="transparent"
                  ></rect>

                  @for (yt of geo.yTicks; track yt.value) {
                    <line
                      [attr.x1]="geo.padLeft"
                      [attr.x2]="geo.width - geo.padRight"
                      [attr.y1]="yt.y"
                      [attr.y2]="yt.y"
                      [attr.stroke]="gridStroke()"
                      stroke-dasharray="4 4"
                      stroke-width="1"
                    ></line>
                    <text
                      class="rb-axis-label"
                      [attr.x]="geo.padLeft - 10"
                      [attr.y]="yt.y + 5"
                      text-anchor="end"
                    >
                      {{ yt.label }}
                    </text>
                  }

                  @for (b of geo.bars; track b.weekdayIndex) {
                    <g
                      tabindex="0"
                      [attr.aria-label]="b.label + ' : moyenne ' + fcfa(b.averageFcfa)"
                      (mouseenter)="hoveredWeekday.set({ label: b.label, averageFcfa: b.averageFcfa })"
                      (focus)="hoveredWeekday.set({ label: b.label, averageFcfa: b.averageFcfa })"
                      (mouseleave)="hoveredWeekday.set(null)"
                      (blur)="hoveredWeekday.set(null)"
                      style="cursor: pointer"
                    >
                      <title>{{ b.label }} : moyenne {{ fcfa(b.averageFcfa) }}</title>
                      <rect
                        [attr.x]="b.x"
                        [attr.y]="b.y"
                        [attr.width]="b.barW"
                        [attr.height]="b.h"
                        [attr.fill]="b.isBest ? bestDayFill() : barTealFill()"
                        rx="4"
                      ></rect>
                      @if (b.showValue) {
                        <text
                          class="rb-value-label"
                          [attr.x]="b.x + b.barW / 2"
                          [attr.y]="b.y - 8"
                          text-anchor="middle"
                          [attr.fill]="b.isBest ? bestValueTextFill() : defaultValueTextFill()"
                        >
                          {{ b.valueLabel }}
                        </text>
                      }
                      <text
                        class="rb-axis-label"
                        [attr.x]="b.x + b.barW / 2"
                        [attr.y]="geo.baseY + 24"
                        text-anchor="middle"
                      >
                        {{ isMobile() ? b.label.slice(0, 3) + '.' : b.label }}
                      </text>
                    </g>
                  }

                  <line
                    [attr.x1]="geo.padLeft"
                    [attr.x2]="geo.width - geo.padRight"
                    [attr.y1]="geo.baseY"
                    [attr.y2]="geo.baseY"
                    [attr.stroke]="axisStroke()"
                    stroke-width="1.5"
                  ></line>
                </svg>
              </div>

              @if (showExplanations) {
                <div
                  id="explain-chart-weekday-averages"
                  data-testid="explain-chart-weekday-averages"
                  role="note"
                  class="rb-explain-box"
                >
                  <div class="rb-explain-box-title">
                    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                    <span>Comment lire ce graphique</span>
                  </div>
                  <p><strong>Ce que vous voyez :</strong> {{ chartCopy.weekdayAverages.voir }}</p>
                  <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.weekdayAverages.lire }}</p>
                  @if (chartCopy.weekdayAverages.aSavoir) {
                    <p class="mt-1"><strong>À savoir :</strong> {{ chartCopy.weekdayAverages.aSavoir }}</p>
                  }
                  @if (weekdaySummary(); as summary) {
                    <p class="rb-explain-case" data-testid="summary-weekday-averages">
                      Dans votre cas : {{ summary }}
                    </p>
                  }
                </div>
              }
            </article>
          }
        }

        <!-- d) Argent encaissé par mode de paiement (2 colonnes sur desktop, 1 sur mobile) -->
        @if (rep.paymentsByMethod; as pay) {
          <article data-testid="chart-payments-by-method" class="rb-chart-card">
            <div>
              <h2 class="text-lg font-extrabold text-[#161d20]">Argent encaissé par mode de paiement</h2>
              <p class="rb-chart-help mt-1">
                Part de chaque moyen d'encaissement reçu sur la période.
              </p>
            </div>

            <div class="mt-4 flex flex-col items-center gap-5 sm:flex-row min-h-[280px] md:min-h-[340px]">
              <div class="relative h-48 w-48 shrink-0">
                <svg
                  class="h-full w-full -rotate-90"
                  viewBox="0 0 100 100"
                  role="img"
                  [attr.aria-label]="'Répartition des encaissements pour un total de ' + fcfa(pay.totalFcfa)"
                  [attr.aria-describedby]="showExplanations ? 'explain-chart-payments-by-method' : null"
                >
                  <circle cx="50" cy="50" r="38" fill="transparent" [attr.stroke]="donutTrackStroke()" stroke-width="14"></circle>
                  @for (seg of donutSegments(); track seg.label) {
                    <circle
                      cx="50"
                      cy="50"
                      r="38"
                      fill="transparent"
                      [attr.stroke]="seg.color"
                      stroke-width="14"
                      [attr.stroke-dasharray]="seg.dasharray"
                      [attr.stroke-dashoffset]="seg.dashoffset"
                    >
                      <title>{{ seg.label }} : {{ fcfa(seg.amountFcfa) }} ({{ seg.percent }} %)</title>
                    </circle>
                  }
                </svg>
                <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                  <span class="text-xs font-bold uppercase tracking-wide text-[#2b3638]">Total</span>
                  <span class="text-sm md:text-base font-extrabold text-[#161d20] leading-tight">
                    {{ plainNumber(pay.totalFcfa) }}
                  </span>
                  <span class="text-xs font-extrabold text-[#004f56]">FCFA</span>
                </div>
              </div>

              <div class="flex-1 w-full space-y-2.5">
                @for (item of pay.items; track item.method; let i = $index) {
                  <div class="flex items-center justify-between gap-2 rounded-lg bg-[#f3fafe] px-3 py-2.5 text-xs md:text-sm">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="h-3.5 w-3.5 shrink-0 rounded-full" [style.background-color]="donutColor(i)"></span>
                      <span class="font-bold text-[#161d20] truncate">{{ item.label }}</span>
                    </div>
                    <div class="text-right shrink-0">
                      <span class="font-extrabold text-[#161d20]">{{ fcfa(item.amountFcfa) }}</span>
                      <span class="ml-1.5 font-extrabold text-[#004f56]">({{ item.percent }} %)</span>
                    </div>
                  </div>
                }
              </div>
            </div>

            @if (showExplanations) {
              <div
                id="explain-chart-payments-by-method"
                data-testid="explain-chart-payments-by-method"
                role="note"
                class="rb-explain-box"
              >
                <div class="rb-explain-box-title">
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                  <span>Comment lire ce graphique</span>
                </div>
                <p><strong>Ce que vous voyez :</strong> {{ chartCopy.paymentsByMethod.voir }}</p>
                <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.paymentsByMethod.lire }}</p>
                @if (paymentsSummary(); as summary) {
                  <p class="rb-explain-case" data-testid="summary-payments-by-method">
                    Dans votre cas : {{ summary }}
                  </p>
                }
              </div>
            }
          </article>
        }

        <!-- e) D'où viennent les réservations (2 colonnes sur desktop, 1 sur mobile) -->
        @if (rep.reservationSources; as src) {
          <article data-testid="chart-reservation-sources" class="rb-chart-card">
            <div>
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-lg font-extrabold text-[#161d20]">D'où viennent les réservations</h2>
                <span class="rounded-full bg-[#eef5f9] px-3 py-1 text-xs md:text-sm font-extrabold text-[#004f56]">
                  {{ src.totalCount }} {{ src.totalCount > 1 ? 'séjours' : 'séjour' }}
                </span>
              </div>
              <p class="rb-chart-help mt-1">
                Façons dont les clients ont réservé leur séjour.
              </p>
            </div>

            <div
              class="mt-4 space-y-3.5 min-h-[280px] md:min-h-[340px] flex flex-col justify-center"
              role="img"
              [attr.aria-label]="'Origine des réservations sur ' + src.totalCount + ' séjours'"
              [attr.aria-describedby]="showExplanations ? 'explain-chart-reservation-sources' : null"
            >
              @for (item of src.items; track item.source; let i = $index) {
                <div>
                  <div class="flex items-center justify-between gap-2 text-xs md:text-sm font-bold">
                    <span class="text-[#161d20]">{{ item.label }}</span>
                    <span class="font-extrabold text-[#004f56]">{{ item.count }} ({{ item.percent }} %)</span>
                  </div>
                  <div class="mt-1.5 h-3.5 w-full overflow-hidden rounded-full bg-[#e8eff3]">
                    <div
                      class="h-full rounded-full"
                      [style.width.%]="item.percent"
                      [style.background-color]="sourceColor(i)"
                    ></div>
                  </div>
                </div>
              }
            </div>

            @if (showExplanations) {
              <div
                id="explain-chart-reservation-sources"
                data-testid="explain-chart-reservation-sources"
                role="note"
                class="rb-explain-box"
              >
                <div class="rb-explain-box-title">
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                  <span>Comment lire ce graphique</span>
                </div>
                <p><strong>Ce que vous voyez :</strong> {{ chartCopy.reservationSources.voir }}</p>
                <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.reservationSources.lire }}</p>
                @if (sourcesSummary(); as summary) {
                  <p class="rb-explain-case" data-testid="summary-reservation-sources">
                    Dans votre cas : {{ summary }}
                  </p>
                }
              </div>
            }
          </article>
        }

        <!-- f) Ventes par catégorie de chambre (2 colonnes sur desktop, 1 sur mobile) -->
        @if (rep.salesByRoomCategory; as roomCats) {
          <article data-testid="chart-sales-by-room-category" class="rb-chart-card">
            <div>
              <h2 class="text-lg font-extrabold text-[#161d20]">Ventes par catégorie de chambre</h2>
              <p class="rb-chart-help mt-1">
                Contribution de chaque catégorie de chambre au revenu hébergement.
              </p>
            </div>

            <div
              class="mt-4 space-y-3.5 min-h-[280px] md:min-h-[340px] flex flex-col justify-center"
              role="img"
              [attr.aria-label]="'Ventes hébergement par catégorie de chambre pour ' + fcfa(roomCats.totalFcfa)"
              [attr.aria-describedby]="showExplanations ? 'explain-chart-sales-by-room-category' : null"
            >
              @for (item of roomCats.items; track item.category) {
                <div class="rounded-xl border border-[#dce4e7] bg-[#f3fafe] p-3.5">
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs md:text-sm">
                    <div>
                      <span class="font-extrabold text-[#161d20]">{{ item.category }}</span>
                      @if (item.nightsCount > 0) {
                        <span class="ml-2 font-bold text-[#2b3638]">
                          ({{ item.nightsCount }} {{ item.nightsCount > 1 ? 'nuitées' : 'nuitée' }})
                        </span>
                      }
                    </div>
                    <div class="text-right">
                      <span class="font-extrabold text-[#004f56]">{{ fcfa(item.amountFcfa) }}</span>
                      <span class="ml-1.5 font-extrabold text-[#161d20]">({{ item.sharePercent }} %)</span>
                    </div>
                  </div>
                  <div class="mt-2 h-3 w-full overflow-hidden rounded-full bg-[#dce4e7]">
                    <div class="h-full rounded-full" [style.background-color]="barTealFill()" [style.width.%]="item.sharePercent"></div>
                  </div>
                </div>
              }
            </div>

            @if (showExplanations) {
              <div
                id="explain-chart-sales-by-room-category"
                data-testid="explain-chart-sales-by-room-category"
                role="note"
                class="rb-explain-box"
              >
                <div class="rb-explain-box-title">
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                  <span>Comment lire ce graphique</span>
                </div>
                <p><strong>Ce que vous voyez :</strong> {{ chartCopy.salesByRoomCategory.voir }}</p>
                <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.salesByRoomCategory.lire }}</p>
                @if (roomCategorySummary(); as summary) {
                  <p class="rb-explain-case" data-testid="summary-sales-by-room-category">
                    Dans votre cas : {{ summary }}
                  </p>
                }
              </div>
            }
          </article>
        }

        <!-- h) Les 10 plats les plus vendus (2 colonnes sur desktop, 1 sur mobile) -->
        @if (rep.topDishes; as dishes) {
          <article data-testid="chart-top-dishes" class="rb-chart-card">
            <div>
              <h2 class="text-lg font-extrabold text-[#161d20]">Les 10 plats les plus vendus</h2>
              <p class="rb-chart-help mt-1">
                Classement par quantités servies au restaurant et bar (commandes annulées exclues).
              </p>
            </div>

            <div
              class="mt-4 space-y-2.5 min-h-[280px] md:min-h-[340px]"
              role="img"
              aria-label="Classement horizontal des 10 plats les plus vendus"
              [attr.aria-describedby]="showExplanations ? 'explain-chart-top-dishes' : null"
            >
              @for (dish of dishes; track dish.name; let i = $index) {
                <div class="rounded-lg bg-[#f3fafe] px-3 py-2.5">
                  <div class="flex flex-wrap items-baseline justify-between gap-2 text-xs md:text-sm">
                    <span class="font-bold text-[#161d20]">
                      <span class="font-extrabold text-[#004f56]">#{{ i + 1 }}</span> {{ dish.name }}
                    </span>
                    <span class="font-extrabold text-[#604100] shrink-0">
                      {{ dish.quantity }} {{ dish.quantity > 1 ? 'ventes' : 'vente' }} &bull; {{ fcfa(dish.amountFcfa) }}
                    </span>
                  </div>
                  <div class="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-[#dce4e7]">
                    <div
                      class="h-full rounded-full"
                      [style.background-color]="barWarmFill()"
                      [style.width.%]="dishBarWidth(dish.quantity, dishes)"
                    ></div>
                  </div>
                </div>
              }
            </div>

            @if (showExplanations) {
              <div
                id="explain-chart-top-dishes"
                data-testid="explain-chart-top-dishes"
                role="note"
                class="rb-explain-box"
              >
                <div class="rb-explain-box-title">
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">info</span>
                  <span>Comment lire ce graphique</span>
                </div>
                <p><strong>Ce que vous voyez :</strong> {{ chartCopy.topDishes.voir }}</p>
                <p class="mt-1"><strong>Comment le lire :</strong> {{ chartCopy.topDishes.lire }}</p>
                @if (chartCopy.topDishes.aSavoir) {
                  <p class="mt-1"><strong>À savoir :</strong> {{ chartCopy.topDishes.aSavoir }}</p>
                }
                @if (topDishesSummary(); as summary) {
                  <p class="rb-explain-case" data-testid="summary-top-dishes">
                    Dans votre cas : {{ summary }}
                  </p>
                }
              </div>
            }
          </article>
        }
      </section>
    }
  `,
})
export class RapportsChartsComponent implements AfterViewInit, OnDestroy {
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  private readonly themeService = inject(ThemeService, { optional: true });
  private resizeObserver: ResizeObserver | null = null;

  readonly isDark = computed(() => Boolean(this.themeService?.isDark()));
  readonly gridStroke = computed(() => (this.isDark() ? '#334155' : '#dce4e7'));
  readonly axisStroke = computed(() => (this.isDark() ? '#64748b' : '#4a585a'));
  readonly trendStroke = computed(() => (this.isDark() ? '#4fd1c5' : '#00666f'));
  readonly prevStroke = computed(() => (this.isDark() ? '#93c5fd' : '#465d7b'));
  readonly barWarmFill = computed(() => (this.isDark() ? '#f59e0b' : '#d97706'));
  readonly barTealFill = computed(() => (this.isDark() ? '#2dd4bf' : '#00666f'));
  readonly bestDayFill = computed(() => (this.isDark() ? '#fbbf24' : '#7e5700'));
  readonly bestValueTextFill = computed(() => (this.isDark() ? '#fcd34d' : '#604100'));
  readonly defaultValueTextFill = computed(() => (this.isDark() ? '#ffffff' : '#161d20'));
  readonly avgStroke = computed(() => (this.isDark() ? '#fca5a5' : '#93000a'));
  readonly incTextFill = computed(() => (this.isDark() ? '#6ee7b7' : '#047857'));
  readonly donutTrackStroke = computed(() => (this.isDark() ? '#334155' : '#e8eff3'));

  readonly reportSignal = signal<RapportsResponse | null>(null);

  readonly Math = Math;

  @Input({ required: true })
  set report(value: RapportsResponse) {
    this.reportSignal.set(value);
    this.hoveredEvo.set(null);
    this.selectedEvo.set(null);
    this.selectedWeek.set(null);
    this.selectedOcc.set(null);
  }

  @Input() comparePrevious = true;
  @Input() showExplanations = true;

  readonly chartCopy = RAPPORTS_CHART_COPY;

  readonly chartWidth = signal<number>(960);
  readonly isMobile = signal<boolean>(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  readonly hoveredEvo = signal<{
    cx: number;
    barY: number;
    fullDateLabel: string;
    amountFcfa: number;
    accommodationFcfa: number;
    restaurantFcfa: number;
    otherFcfa: number;
  } | null>(null);
  readonly selectedEvo = signal<{
    cx: number;
    barY: number;
    fullDateLabel: string;
    amountFcfa: number;
    accommodationFcfa: number;
    restaurantFcfa: number;
    otherFcfa: number;
  } | null>(null);

  readonly activeEvoTooltip = computed(() => {
    const bar = this.hoveredEvo() ?? this.selectedEvo();
    const geo = this.evolutionGeo();
    if (!bar || !geo) return null;
    const tooltipW = Math.min(248, geo.width - 16);
    const tooltipH = 122;
    const rawLeft = bar.cx - tooltipW / 2;
    const left = Math.max(8, Math.min(geo.width - tooltipW - 8, Math.round(rawLeft)));
    const rawTop = bar.barY - tooltipH - 12;
    const top =
      rawTop >= 8
        ? Math.round(rawTop)
        : Math.max(8, Math.min(geo.height - tooltipH - 8, Math.round(geo.padTop + 8)));
    return { bar, left, top };
  });
  readonly hoveredWeek = signal<{
    summaryLabel: string;
    total: number;
    heb: number;
    rest: number;
    other: number;
  } | null>(null);
  readonly selectedWeek = signal<{
    summaryLabel: string;
    total: number;
    heb: number;
    rest: number;
    other: number;
  } | null>(null);
  readonly activeWeek = computed(() => this.hoveredWeek() ?? this.selectedWeek());

  readonly hoveredOcc = signal<{
    cleanLabel: string;
    occupiedRooms: number;
    activeRooms: number;
    percent: number;
  } | null>(null);
  readonly selectedOcc = signal<{
    cleanLabel: string;
    occupiedRooms: number;
    activeRooms: number;
    percent: number;
  } | null>(null);
  readonly activeOcc = computed(() => this.hoveredOcc() ?? this.selectedOcc());

  readonly hoveredWeekday = signal<{ label: string; averageFcfa: number } | null>(null);

  ngAfterViewInit(): void {
    this.measureContainer();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.measureContainer();
      });
      this.resizeObserver.observe(this.hostRef.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private measureContainer(): void {
    const el = this.hostRef.nativeElement;
    if (!el) return;
    const mobile = typeof window !== 'undefined' ? window.innerWidth < 768 : el.clientWidth < 640;
    this.isMobile.set(mobile);

    const svgHost = el.querySelector('.rb-svg-host') as HTMLElement | null;
    let measured = svgHost ? Math.floor(svgHost.getBoundingClientRect().width) : 0;
    if (measured < 200) {
      const hostW = Math.floor(el.getBoundingClientRect().width);
      measured = Math.max(260, hostW - (mobile ? 36 : 52));
    }
    if (measured > 0 && measured !== this.chartWidth()) {
      this.chartWidth.set(measured);
    }
  }

  readonly roundedAvgRooms = computed(() => {
    const occ = this.reportSignal()?.occupancyByDay;
    return occ ? Math.round(occ.averageRooms) : 0;
  });

  readonly occupancyHelpText = computed(() => {
    const occ = this.reportSignal()?.occupancyByDay;
    if (!occ) return '';
    const avgPct = Math.round(occ.averagePercent);
    const avgRooms = Math.round(occ.averageRooms);
    const unit = avgRooms === 1 ? 'chambre' : 'chambres';
    return `En moyenne ${avgPct} % des chambres occupées (${avgRooms} ${unit} sur ${occ.activeRoomsCount} en moyenne, arrondi à l'unité)`;
  });

  readonly evolutionGeo = computed(() => {
    const evo = this.reportSignal()?.evolution;
    if (!evo?.points?.length) return null;
    const mobile = this.isMobile();
    return buildRichEvolutionGeometry(evo, {
      width: this.chartWidth(),
      plotHeight: mobile ? 290 : 370,
      isMobile: mobile,
    });
  });

  readonly stackedWeeksGeo = computed(() => {
    const weeks = this.reportSignal()?.salesByTypeByWeek;
    if (!weeks?.length) return null;
    const mobile = this.isMobile();
    return buildStackedWeeksGeometry(weeks, {
      width: this.chartWidth(),
      plotHeight: mobile ? 290 : 350,
      isMobile: mobile,
    });
  });

  readonly occupancyGeo = computed(() => {
    const occ = this.reportSignal()?.occupancyByDay;
    if (!occ?.points?.length) return null;
    const mobile = this.isMobile();
    return buildOccupancyBarsGeometry(occ.points, occ.averageRooms, occ.activeRoomsCount, {
      width: this.chartWidth(),
      plotHeight: mobile ? 290 : 350,
      isMobile: mobile,
    });
  });

  readonly weekdayGeo = computed(() => {
    const w = this.reportSignal()?.weekdayAverages;
    if (!w?.length) return null;
    const mobile = this.isMobile();
    return buildWeekdayGeometry(w, {
      width: this.chartWidth(),
      plotHeight: mobile ? 290 : 350,
      isMobile: mobile,
    });
  });

  // Libellé simple de la courbe verte et phrases « Dans votre cas » issues de @residence-blue/shared
  readonly evoTrendLabel = computed<string>(() => {
    const g = this.reportSignal()?.evolution?.granularity ?? 'day';
    return getRapportsEvolutionTrendLabel(g);
  });

  readonly evolutionCasePhrase = computed<string | null>(() =>
    buildEvolutionCasePhrase(this.reportSignal()),
  );

  readonly additionalEvolutionInsights = computed(() =>
    getAdditionalEvolutionInsights(this.reportSignal()),
  );

  readonly stackedWeeksSummary = computed<string | null>(() =>
    buildWeeklySalesCasePhrase(this.reportSignal()),
  );

  readonly occupancySummary = computed<string | null>(() =>
    buildOccupancyByDayCasePhrase(this.reportSignal()),
  );

  readonly weekdaySummary = computed<string | null>(() =>
    buildWeekdayCasePhrase(this.reportSignal()),
  );

  readonly paymentsSummary = computed<string | null>(() =>
    buildPaymentsCasePhrase(this.reportSignal()),
  );

  readonly sourcesSummary = computed<string | null>(() =>
    buildSourcesCasePhrase(this.reportSignal()),
  );

  readonly roomCategorySummary = computed<string | null>(() =>
    buildRoomCategoryCasePhrase(this.reportSignal()),
  );

  readonly topDishesSummary = computed<string | null>(() =>
    buildTopDishesCasePhrase(this.reportSignal()),
  );

  donutSegments() {
    const items = this.reportSignal()?.paymentsByMethod?.items || [];
    return buildDonutSegments(
      items.map((it, idx) => ({
        label: it.label,
        amountFcfa: it.amountFcfa,
        percent: it.percent,
        color: this.donutColor(idx),
      })),
    );
  }

  donutColor(idx: number): string {
    const palette = this.isDark() ? DONUT_COLORS_DARK : DONUT_COLORS_LIGHT;
    return palette[idx % palette.length];
  }

  sourceColor(idx: number): string {
    const palette = this.isDark() ? SOURCE_COLORS_DARK : SOURCE_COLORS_LIGHT;
    return palette[idx % palette.length];
  }

  dishBarWidth(qty: number, list: Array<{ quantity: number }>): number {
    const maxQty = Math.max(...list.map((d) => d.quantity), 1);
    return Math.max(6, Math.round((qty * 100) / maxQty));
  }

  fcfa(amount: number): string {
    return formatRapportsFcfa(amount);
  }

  plainNumber(amount: number): string {
    return formatPlainNumber(amount);
  }

  cleanDate(raw: string): string {
    return formatShortDateLabel(raw);
  }
}
