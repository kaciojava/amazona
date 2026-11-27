// TESTES DE INTEGRAÇÃO - rotas de usuários
// Aqui as camadas trabalham juntas: rota (Express) -> middleware de auth -> modelo -> MongoDB real.
// O Supertest chama o app Express direto em memória (sem abrir porta).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../backend/app.js';
import User from '../../backend/models/userModel.js';
import { connectDb, clearDb, disconnectDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';

beforeAll(connectDb);
beforeEach(clearDb);
afterAll(disconnectDb);

describe('POST /api/users/register', () => {
  it('cria o usuário (200), devolve token e grava a senha criptografada', async () => {
    const res = await request(app)
      .post('/api/users/register')
      .send({ name: 'Ana', email: 'ana@teste.com', password: 'segredo' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Ana', email: 'ana@teste.com', isAdmin: false });
    expect(res.body.token).toBeTruthy();

    const salvo = await User.findOne({ email: 'ana@teste.com' });
    expect(salvo).not.toBeNull();
    expect(salvo.password).not.toBe('segredo'); // nunca guardar senha pura
  });

  it('retorna erro (500) ao tentar cadastrar e-mail duplicado', async () => {
    const body = { name: 'Ana', email: 'dup@teste.com', password: '1234' };
    await request(app).post('/api/users/register').send(body);
    await User.init(); // garante o índice unique criado
    const res = await request(app).post('/api/users/register').send(body);
    expect(res.status).toBe(500);
    expect(res.body.message).toMatch(/duplicate key/i);
  });

  it('retorna erro de validação quando faltam campos', async () => {
    const res = await request(app).post('/api/users/register').send({ email: 'x@x.com', password: '1' });
    expect(res.status).toBe(500);
    expect(res.body.message).toMatch(/name/i);
  });
});

describe('POST /api/users/signin', () => {
  it('autentica com credenciais corretas', async () => {
    const { user } = await createUser({ email: 'login@teste.com' });
    const res = await request(app)
      .post('/api/users/signin')
      .send({ email: 'login@teste.com', password: '1234' });
    expect(res.status).toBe(200);
    expect(res.body._id).toBe(String(user._id));
    expect(res.body.token).toBeTruthy();
  });

  it('retorna 401 com senha errada', async () => {
    await createUser({ email: 'login@teste.com' });
    const res = await request(app)
      .post('/api/users/signin')
      .send({ email: 'login@teste.com', password: 'errada' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('retorna 401 para e-mail inexistente', async () => {
    const res = await request(app)
      .post('/api/users/signin')
      .send({ email: 'naoexiste@teste.com', password: '1234' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/users/:id', () => {
  it('retorna o usuário existente', async () => {
    const { user } = await createUser();
    const res = await request(app).get(`/api/users/${user._id}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(user.email);
  });

  it('retorna 404 quando não existe', async () => {
    const res = await request(app).get('/api/users/64b64b64b64b64b64b64b64b');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('User Not Found');
  });
});

describe('PUT /api/users/profile', () => {
  it('exige autenticação', async () => {
    const res = await request(app).put('/api/users/profile').send({ name: 'Novo' });
    expect(res.status).toBe(401);
  });

  it('atualiza nome e senha do usuário logado', async () => {
    const { token } = await createUser({ email: 'perfil@teste.com' });
    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nome Novo', password: 'novaSenha' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Nome Novo');

    // a nova senha realmente funciona no login
    const login = await request(app)
      .post('/api/users/signin')
      .send({ email: 'perfil@teste.com', password: 'novaSenha' });
    expect(login.status).toBe(200);
  });
});

describe('rotas de administrador', () => {
  it('GET /api/users nega usuário comum (401) e permite admin (200)', async () => {
    const comum = await createUser();
    const admin = await createUser({ isAdmin: true });

    const negado = await request(app).get('/api/users').set('Authorization', `Bearer ${comum.token}`);
    expect(negado.status).toBe(401);

    const ok = await request(app).get('/api/users').set('Authorization', `Bearer ${admin.token}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toHaveLength(2);
  });

  it('DELETE /api/users/:id remove o usuário do banco', async () => {
    const admin = await createUser({ isAdmin: true });
    const alvo = await createUser();
    const res = await request(app)
      .delete(`/api/users/${alvo.user._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(await User.findById(alvo.user._id)).toBeNull();
  });

  it('não permite apagar o admin principal (admin@example.com)', async () => {
    const admin = await createUser({ isAdmin: true });
    const principal = await createUser({ email: 'admin@example.com', isAdmin: true });
    const res = await request(app)
      .delete(`/api/users/${principal.user._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Can Not Delete Admin User');
  });

  it('PUT /api/users/:id promove usuário a vendedor', async () => {
    const admin = await createUser({ isAdmin: true });
    const alvo = await createUser();
    const res = await request(app)
      .put(`/api/users/${alvo.user._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isSeller: true });
    expect(res.status).toBe(200);
    expect((await User.findById(alvo.user._id)).isSeller).toBe(true);
  });
});
