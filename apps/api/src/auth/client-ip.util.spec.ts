import {
  isTrustedProxyIp,
  normalizeIp,
  parseTrustedProxies,
  resolveClientIp,
  resolveExpressTrustProxySetting,
} from './client-ip.util';

describe('client-ip.util — extraction sécurisée de l’IP client derrière proxy', () => {
  const originalEnv = process.env.TRUSTED_PROXIES;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.TRUSTED_PROXIES;
    } else {
      process.env.TRUSTED_PROXIES = originalEnv;
    }
  });

  it('normalise IPv4, IPv4-mapped IPv6, IPv6 avec port/crochets et rejette les valeurs invalides', () => {
    expect(normalizeIp('192.168.1.20')).toBe('192.168.1.20');
    expect(normalizeIp('::ffff:192.168.1.20')).toBe('192.168.1.20');
    expect(normalizeIp('192.168.1.20:54321')).toBe('192.168.1.20');
    expect(normalizeIp('[::1]:8080')).toBe('::1');
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80::1');
    expect(normalizeIp('pas-une-ip')).toBe('unknown');
    expect(normalizeIp('')).toBe('unknown');
  });

  it('ignore totalement X-Forwarded-For et X-Real-IP par défaut lorsque TRUSTED_PROXIES est vide', () => {
    delete process.env.TRUSTED_PROXIES;
    const req: any = {
      socket: { remoteAddress: '::ffff:41.82.10.15' },
      headers: {
        'x-forwarded-for': '8.8.8.8, 1.1.1.1',
        'x-real-ip': '9.9.9.9',
      },
      ip: '8.8.8.8',
    };
    expect(resolveClientIp(req)).toBe('41.82.10.15');
    expect(resolveExpressTrustProxySetting()).toBe(false);
  });

  it('ignore X-Forwarded-For si la connexion TCP directe ne vient pas d’un proxy de confiance', () => {
    const req: any = {
      socket: { remoteAddress: '198.51.100.77' },
      headers: { 'x-forwarded-for': '196.200.1.50' },
      ip: '196.200.1.50',
    };
    expect(resolveClientIp(req, '172.18.0.0/16,127.0.0.1')).toBe('198.51.100.77');
  });

  it('lit X-Forwarded-For de droite à gauche si le pair TCP direct est un proxy de confiance (en ignorant les IP falsifiées à gauche)', () => {
    const req: any = {
      socket: { remoteAddress: '172.18.0.4' },
      headers: {
        // Un navigateur envoie 1.2.3.4, puis Nginx ajoute 196.200.1.50 à droite
        'x-forwarded-for': '1.2.3.4, 196.200.1.50',
      },
      ip: '1.2.3.4',
    };
    expect(resolveClientIp(req, '172.18.0.0/16')).toBe('196.200.1.50');
  });

  it('saute plusieurs sauts de proxys de confiance de droite à gauche', () => {
    const req: any = {
      socket: { remoteAddress: '172.18.0.9' },
      headers: {
        'x-forwarded-for': '4.4.4.4, 196.200.2.30, 172.18.0.2',
      },
      ip: '4.4.4.4',
    };
    expect(resolveClientIp(req, '172.18.0.0/16')).toBe('196.200.2.30');
  });

  it('revient à l’IP TCP directe si une valeur X-Forwarded-For est invalide', () => {
    const req: any = {
      socket: { remoteAddress: '127.0.0.1' },
      headers: { 'x-forwarded-for': 'garbage-value' },
      ip: '127.0.0.1',
    };
    expect(resolveClientIp(req, 'loopback')).toBe('127.0.0.1');
  });

  it('reconnaît le mot-clé loopback et les plages CIDR dans TRUSTED_PROXIES', () => {
    const rules = parseTrustedProxies('loopback, 10.20.0.0/16');
    expect(isTrustedProxyIp('127.0.0.1', rules)).toBe(true);
    expect(isTrustedProxyIp('::1', rules)).toBe(true);
    expect(isTrustedProxyIp('10.20.4.55', rules)).toBe(true);
    expect(isTrustedProxyIp('10.21.4.55', rules)).toBe(false);
    expect(resolveExpressTrustProxySetting('loopback, 10.20.0.0/16')).toEqual([
      'loopback',
      '10.20.0.0/16',
    ]);
  });
});
