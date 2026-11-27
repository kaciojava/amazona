// TESTE DE SISTEMA (ponta a ponta)
// Aqui NADA é simulado: sobe-se o servidor de verdade (node backend/server.js),
// conectado ao MongoDB, e um "cliente" percorre a jornada completa via HTTP real:
//   cadastro -> login -> consulta de produtos -> pedido -> pagamento -> entrega (admin)
// No fim, o servidor é reiniciado para provar que os dados persistiram no banco.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';
import { connectDb, disconnectDb, clearDb, TEST_DB_URL } from '../helpers/db.js';

const PORT = 5055;
const BASE = `http://127.0.0.1:${PORT}`;
let server;

async function startServer() {
  server = spawn('node', ['backend/server.js'], {
    env: { ...process.env, PORT: String(PORT), MONGODB_URL: TEST_DB_URL, JWT_SECRET: 'segredo-de-teste' },
    stdio: 'ignore',
  });
  // espera o servidor responder (até ~15s)
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/config/paypal`);
      if (r.ok) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Servidor não subiu a tempo');
}

async function stopServer() {
  if (!server) return;
  server.kill();
  await new Promise((r) => server.once('exit', r));
  server = undefined;
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  await connectDb();
  await clearDb();
  await startServer();
});

afterAll(async () => {
  await stopServer();
  await disconnectDb();
});

describe('Jornada completa de compra', () => {
  const ctx = {};

  it('1. popula o banco (seed) com usuários e produtos de exemplo', async () => {
    const users = await api('/api/users/seed');
    expect(users.status).toBe(200);
    const products = await api('/api/products/seed');
    expect(products.status).toBe(200);
    expect(products.body.createdProducts.length).toBeGreaterThan(0);
  });

  it('2. cliente se cadastra e já recebe token', async () => {
    const res = await api('/api/users/register', {
      method: 'POST',
      body: { name: 'Cliente E2E', email: 'e2e@teste.com', password: 'senha123' },
    });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  it('3. login com senha errada é barrado e com senha certa funciona', async () => {
    const ruim = await api('/api/users/signin', { method: 'POST', body: { email: 'e2e@teste.com', password: 'x' } });
    expect(ruim.status).toBe(401);

    const bom = await api('/api/users/signin', { method: 'POST', body: { email: 'e2e@teste.com', password: 'senha123' } });
    expect(bom.status).toBe(200);
    ctx.token = bom.body.token;
  });

  it('4. consulta a lista de produtos e abre o detalhe de um deles', async () => {
    const lista = await api('/api/products');
    expect(lista.status).toBe(200);
    expect(lista.body.products.length).toBeGreaterThan(0);
    ctx.produto = lista.body.products[0];

    const detalhe = await api(`/api/products/${ctx.produto._id}`);
    expect(detalhe.status).toBe(200);
    expect(detalhe.body.name).toBe(ctx.produto.name);
  });

  it('5. cria um pedido com o produto escolhido', async () => {
    const { produto } = ctx;
    const res = await api('/api/orders', {
      method: 'POST',
      token: ctx.token,
      body: {
        orderItems: [{ name: produto.name, qty: 1, image: produto.image, price: produto.price, product: produto._id }],
        shippingAddress: { fullName: 'Cliente E2E', address: 'Rua 1', city: 'Recife', postalCode: '50000-000', country: 'Brasil' },
        paymentMethod: 'PayPal',
        itemsPrice: produto.price,
        shippingPrice: 0,
        taxPrice: 0,
        totalPrice: produto.price,
      },
    });
    expect(res.status).toBe(201);
    ctx.pedidoId = res.body.order._id;
  });

  it('6. paga o pedido', async () => {
    const res = await api(`/api/orders/${ctx.pedidoId}/pay`, {
      method: 'PUT',
      token: ctx.token,
      body: { id: 'PAY-E2E', status: 'COMPLETED', update_time: 'hoje', email_address: 'e2e@teste.com' },
    });
    expect(res.status).toBe(200);
    expect(res.body.order.isPaid).toBe(true);
  });

  it('7. o admin marca o pedido como entregue', async () => {
    const admin = await api('/api/users/signin', { method: 'POST', body: { email: 'admin@example.com', password: '1234' } });
    expect(admin.status).toBe(200);
    const res = await api(`/api/orders/${ctx.pedidoId}/deliver`, { method: 'PUT', token: admin.body.token });
    expect(res.status).toBe(200);
  });

  it('8. cliente vê o pedido pago e entregue em "meus pedidos"', async () => {
    const res = await api('/api/orders/mine', { token: ctx.token });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ isPaid: true, isDelivered: true });
  });

  it('9. após reiniciar o servidor, os dados continuam no banco (persistência)', async () => {
    await stopServer();
    await startServer();
    const res = await api(`/api/orders/${ctx.pedidoId}`, { token: ctx.token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ isPaid: true, isDelivered: true });
  });
});
