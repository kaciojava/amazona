// TESTES DE REGRESSÃO
// Cada teste aqui nasceu de um BUG REAL encontrado no projeto. Depois de corrigido,
// o teste fica na suíte para sempre: se alguém reintroduzir o erro, o CI fica vermelho.
// (Além disso, TODA a suíte - unit, integração e sistema - roda a cada push, o que
// já é a regressão geral do projeto.)
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../backend/app.js';
import User from '../../backend/models/userModel.js';
import { connectDb, clearDb, disconnectDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';

beforeAll(connectDb);
beforeEach(clearDb);
afterAll(disconnectDb);

describe('BUG-001: POST /api/orders sem orderItems quebrava com erro interno', () => {
  it('deve responder 400 "Cart is empty" em vez de 500 (TypeError)', async () => {
    const { token } = await createUser();
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ paymentMethod: 'PayPal' }); // sem o campo orderItems
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Cart is empty');
  });
});

describe('BUG-002: PUT /api/users/profile ficava sem resposta se o usuário do token não existe mais', () => {
  it('deve responder 404 "User Not Found"', async () => {
    const { token, user } = await createUser();
    await User.deleteOne({ _id: user._id }); // token ainda é válido, mas o usuário foi removido
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Fantasma' })
      .timeout(3000); // se a rota travar, o teste falha por timeout em vez de ficar preso
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('User Not Found');
  });
});
