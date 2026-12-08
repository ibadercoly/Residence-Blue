import { resolveMetNoSymbolCode, resolveWeatherCodeInfo } from '../meteo';

describe('meteo.ts — table des codes météo vers libellés français et icônes', () => {
  it('associe les codes météo principaux à leur libellé simple et leur icône', () => {
    expect(resolveWeatherCodeInfo(0)).toEqual({ code: 0, label: 'Ciel dégagé', icon: 'sun' });
    expect(resolveWeatherCodeInfo(2)).toEqual({ code: 2, label: 'Éclaircies', icon: 'partly-cloudy' });
    expect(resolveWeatherCodeInfo(3)).toEqual({ code: 3, label: 'Nuageux', icon: 'cloudy' });
    expect(resolveWeatherCodeInfo(45)).toEqual({ code: 45, label: 'Brouillard', icon: 'fog' });
    expect(resolveWeatherCodeInfo(63)).toEqual({ code: 63, label: 'Pluie modérée', icon: 'rain' });
    expect(resolveWeatherCodeInfo(95)).toEqual({ code: 95, label: 'Orage', icon: 'storm' });
  });

  it('retourne un repli sûr en français pour un code inconnu ou non fini', () => {
    expect(resolveWeatherCodeInfo(999)).toEqual({ code: 999, label: 'Temps variable', icon: 'partly-cloudy' });
    expect(resolveWeatherCodeInfo(Number.NaN)).toEqual({ code: -1, label: 'Temps variable', icon: 'partly-cloudy' });
  });

  it('convertit les symbol_code MET Norway (jour, nuit, pluie, orage) vers la table partagée', () => {
    expect(resolveMetNoSymbolCode('clearsky_day')).toEqual({
      code: 0,
      label: 'Ciel dégagé',
      icon: 'sun',
      isDay: true,
    });
    expect(resolveMetNoSymbolCode('clearsky_night')).toEqual({
      code: 0,
      label: 'Ciel dégagé',
      icon: 'sun',
      isDay: false,
    });
    expect(resolveMetNoSymbolCode('lightrain_day')).toEqual({
      code: 61,
      label: 'Pluie faible',
      icon: 'rain',
      isDay: true,
    });
    expect(resolveMetNoSymbolCode('rainandthunder', false)).toEqual({
      code: 95,
      label: 'Orage',
      icon: 'storm',
      isDay: false,
    });
    expect(resolveMetNoSymbolCode('fog', true)).toEqual({
      code: 45,
      label: 'Brouillard',
      icon: 'fog',
      isDay: true,
    });
  });
});
