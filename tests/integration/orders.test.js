// TESTES DE INTEGRAÇÃO - rotas de pedidos
// O envio de e-mail (Mailgun) é um serviço EXTERNO, então é trocado por um mock.
// Todo o resto (rota, auth, modelo, MongoDB) é real.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

const sendMock = vi.fn();
vi.mock('../../backend/utils.js', async (importOriginal) => ({
  ...(await importOriginal()),
  mailgun: () => ({ messages: () => ({ send: sendMock }) }),
}));

const { default: app } = await import('../../backend/app.js');
const { default: Order } = await import('../../backend/models/orderModel.js');
const { connectDb, clearDb, disconnectDb } = await import('../helpers/db.js');
const { createUser, createProduct, orderBody } = await import('../helpers/factories.js');

beforeAll(connectDb);
beforeEach(async () => {
  await clearDb();
  sendMock.mockReset();
});
afterAll(disconnectDb);

describe('POST /api/orders', () => {
  it('cria o pedido (201) ligado ao usuário logado', async () => {
    const { token, user } = await createUser();
    const produto = await createProduct();
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send(orderBody(produto));

    expect(res.status).toBe(201);
    expect(res.body.message).toBe('New Order Created');
    const salvo = await Order.findById(res.body.order._id);
    expect(String(salvo.user)).toBe(String(user._id));
    expect(salvo.totalPrice).toBe(225);
    expect(salvo.isPaid).toBe(false);
  });

  it('exige autenticação (401)', async () => {
    const produto = await createProduct();
    const res = await request(app).post('/api/orders').send(orderBody(produto));
    expect(res.status).toBe(401);
  });

  it('recusa carrinho vazio (400)', async () => {
    const { token } = await createUser();
    const produto = await createProduct();
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send(orderBody(produto, { orderItems: [] }));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Cart is empty');
  });

  it('retorna erro de validação se faltar endereço', async () => {
    const { token } = await createUser();
    const produto = await createProduct();
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send(orderBody(produto, { shippingAddress: {} }));
    expect(res.status).toBe(500);
    expect(res.body.message).toMatch(/shippingAddress/);
  });
});

describe('GET pedidos', () => {
  it('/mine devolve só os pedidos do próprio usuário', async () => {
    const a = await createUser();
    const b = await createUser();
    const produto = await createProduct();
    await request(app).post('/api/orders').set('Authorization', `Bearer ${a.token}`).send(orderBody(produto));
    await request(app).post('/api/orders').set('Authorization', `Bearer ${b.token}`).send(orderBody(produto));

    const res = await request(app).get('/api/orders/mine').set('Authorization', `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(String(res.body[0].user)).toBe(String(a.user._id));
  });

  it('/:id retorna 404 se o pedido não existe', async () => {
    const { token } = await createUser();
    const res = await request(app).get('/api/orders/64b64b64b64b64b64b64b64b').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Order Not Found');
  });

  it('listagem geral é só para vendedor/admin', async () => {
    const comum = await createUser();
    const admin = await createUser({ isAdmin: true });
    expect((await request(app).get('/api/orders').set('Authorization', `Bearer ${comum.token}`)).status).toBe(401);
    expect((await request(app).get('/api/orders').set('Authorization', `Bearer ${admin.token}`)).status).toBe(200);
  });

  it('/summary agrega total de pedidos e vendas (admin)', async () => {
    const admin = await createUser({ isAdmin: true });
    const cliente = await createUser();
    const produto = await createProduct();
    for (let i = 0; i < 2; i++) {
      await request(app).post('/api/orders').set('Authorization', `Bearer ${cliente.token}`).send(orderBody(produto));
    }
    const res = await request(app).get('/api/orders/summary').set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(res.body.orders[0]).toMatchObject({ numOrders: 2, totalSales: 450 });
    expect(res.body.users[0].numUsers).toBe(2);
  });
});

describe('PUT /api/orders/:id/pay', () => {
  it('marca como pago, grava o resultado do PayPal e dispara o e-mail', async () => {
    const { token } = await createUser();
    const produto = await createProduct();
    const criado = await request(app).post('/api/orders').set('Authorization', `Bearer ${token}`).send(orderBody(produto));

    const res = await request(app)
      .put(`/api/orders/${criado.body.order._id}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ id: 'PAY-1', status: 'COMPLETED', update_time: 'agora', email_address: 'c@c.com' });

    expect(res.status).toBe(200);
    const salvo = await Order.findById(criado.body.order._id);
    expect(salvo.isPaid).toBe(true);
    expect(salvo.paidAt).toBeInstanceOf(Date);
    expect(salvo.paymentResult.id).toBe('PAY-1');
    expect(sendMock).toHaveBeenCalledOnce(); // e-mail "enviado" (mock)
  });

  it('retorna 404 para pedido inexistente', async () => {
    const { token } = await createUser();
    const res = await request(app).put('/api/orders/64b64b64b64b64b64b64b64b/pay').set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(404);
  });
});

describe('entrega e remoção (admin)', () => {
  it('somente admin marca como entregue', async () => {
    const cliente = await createUser();
    const admin = await createUser({ isAdmin: true });
    const produto = await createProduct();
    const criado = await request(app).post('/api/orders').set('Authorization', `Bearer ${cliente.token}`).send(orderBody(produto));
    const id = criado.body.order._id;

    const negado = await request(app).put(`/api/orders/${id}/deliver`).set('Authorization', `Bearer ${cliente.token}`);
    expect(negado.status).toBe(401);

    const ok = await request(app).put(`/api/orders/${id}/deliver`).set('Authorization', `Bearer ${admin.token}`);
    expect(ok.status).toBe(200);
    expect((await Order.findById(id)).isDelivered).toBe(true);
  });

  it('admin remove o pedido do banco', async () => {
    const cliente = await createUser();
    const admin = await createUser({ isAdmin: true });
    const produto = await createProduct();
    const criado = await request(app).post('/api/orders').set('Authorization', `Bearer ${cliente.token}`).send(orderBody(produto));
    const id = criado.body.order._id;
    const res = await request(app).delete(`/api/orders/${id}`).set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(await Order.findById(id)).toBeNull();
  });
});
