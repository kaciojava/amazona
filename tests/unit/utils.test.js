// TESTES UNITÁRIOS de backend/utils.js
// Aqui NÃO há banco nem servidor: testamos funções isoladas, com "req/res falsos"
// (mocks criados com vi.fn()). Por isso são rápidos e sempre dão o mesmo resultado.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import mg from 'mailgun-js';
import {
  generateToken,
  isAuth,
  isAdmin,
  isSeller,
  isSellerOrAdmin,
  mailgun,
  payOrderEmailTemplate,
} from '../../backend/utils.js';

// Substitui a biblioteca de e-mail por uma versão falsa (nenhum e-mail real é enviado)
vi.mock('mailgun-js', () => ({ default: vi.fn(() => ({ fake: true })) }));

// Cria um objeto "res" falso que registra as chamadas de status() e send()
function fakeRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.send = vi.fn(() => res);
  return res;
}

describe('generateToken', () => {
  it('gera um JWT com os dados do usuário', () => {
    const user = { _id: 'abc', name: 'Ana', email: 'a@a.com', isAdmin: true, isSeller: false };
    const decoded = jwt.verify(generateToken(user), process.env.JWT_SECRET);
    expect(decoded).toMatchObject(user);
  });

  it('define expiração de 30 dias', () => {
    const decoded = jwt.decode(generateToken({ _id: '1' }));
    expect(decoded.exp - decoded.iat).toBe(30 * 24 * 60 * 60);
  });
});

describe('isAuth', () => {
  let res, next;
  beforeEach(() => {
    res = fakeRes();
    next = vi.fn();
  });

  it('responde 401 "No Token" quando não há header Authorization', () => {
    isAuth({ headers: {} }, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.send).toHaveBeenCalledWith({ message: 'No Token' });
    expect(next).not.toHaveBeenCalled();
  });

  it('responde 401 "Invalid Token" para token inválido', () => {
    isAuth({ headers: { authorization: 'Bearer lixo' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.send).toHaveBeenCalledWith({ message: 'Invalid Token' });
    expect(next).not.toHaveBeenCalled();
  });

  it('chama next() e preenche req.user com token válido', () => {
    const token = generateToken({ _id: 'u1', name: 'Ana', email: 'a@a.com' });
    const req = { headers: { authorization: `Bearer ${token}` } };
    isAuth(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(req.user._id).toBe('u1');
  });
});

describe.each([
  ['isAdmin', isAdmin, { isAdmin: true }, { isAdmin: false, isSeller: true }, 'Invalid Admin Token'],
  ['isSeller', isSeller, { isSeller: true }, { isSeller: false, isAdmin: true }, 'Invalid Seller Token'],
])('%s', (_nome, middleware, usuarioOk, usuarioNegado, mensagem) => {
  it('permite o perfil correto', () => {
    const next = vi.fn();
    middleware({ user: usuarioOk }, fakeRes(), next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('nega outro perfil com 401', () => {
    const res = fakeRes();
    const next = vi.fn();
    middleware({ user: usuarioNegado }, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.send).toHaveBeenCalledWith({ message: mensagem });
    expect(next).not.toHaveBeenCalled();
  });

  it('nega quando não há usuário na requisição', () => {
    const res = fakeRes();
    middleware({}, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('isSellerOrAdmin', () => {
  it.each([
    [{ isAdmin: true }, true],
    [{ isSeller: true }, true],
    [{ isAdmin: false, isSeller: false }, false],
  ])('usuário %o -> permitido=%s', (user, permitido) => {
    const next = vi.fn();
    const res = fakeRes();
    isSellerOrAdmin({ user }, res, next);
    expect(next.mock.calls.length).toBe(permitido ? 1 : 0);
    if (!permitido) expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('mailgun', () => {
  it('configura o cliente com as variáveis de ambiente', () => {
    process.env.MAILGUN_API_KEY = 'chave';
    // Obs.: o nome da variável no código é MAILGUN_DOMIAN (com erro de digitação);
    // o teste documenta o comportamento atual.
    process.env.MAILGUN_DOMIAN = 'mg.exemplo.com';
    mailgun();
    expect(mg).toHaveBeenCalledWith({ apiKey: 'chave', domain: 'mg.exemplo.com' });
  });
});

describe('payOrderEmailTemplate', () => {
  const order = {
    _id: 'pedido123',
    createdAt: new Date('2026-01-15T12:00:00Z'),
    user: { name: 'Maria' },
    orderItems: [
      { name: 'Camisa', qty: 2, price: 50 },
      { name: 'Tênis', qty: 1, price: 199.9 },
    ],
    itemsPrice: 299.9,
    taxPrice: 45,
    shippingPrice: 10,
    totalPrice: 354.9,
    paymentMethod: 'PayPal',
    shippingAddress: {
      fullName: 'Maria Silva',
      address: 'Rua B, 20',
      city: 'Olinda',
      country: 'Brasil',
      postalCode: '53000-000',
    },
  };

  it('inclui nome do cliente, id do pedido e data', () => {
    const html = payOrderEmailTemplate(order);
    expect(html).toContain('Hi Maria');
    // createdAt é um Date: o template usa toString().substring(0, 10), ex.: "Thu Jan 15"
    // (regex para não depender do fuso horário da máquina)
    expect(html).toMatch(/\[Order pedido123\] \([A-Z][a-z]{2} [A-Z][a-z]{2} \d{2}\)/);
  });

  it('lista todos os itens e formata preços com 2 casas decimais', () => {
    const html = payOrderEmailTemplate(order);
    expect(html).toContain('Camisa');
    expect(html).toContain('Tênis');
    expect(html).toContain('$199.90');
    expect(html).toContain('$354.90');
  });

  it('inclui forma de pagamento e endereço de entrega', () => {
    const html = payOrderEmailTemplate(order);
    expect(html).toContain('PayPal');
    expect(html).toContain('Maria Silva');
    expect(html).toContain('Olinda');
  });
});
