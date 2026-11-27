// TESTES DE INTEGRAÇÃO - rotas de produtos (filtros, paginação, permissões, avaliações)
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../backend/app.js';
import Product from '../../backend/models/productModel.js';
import { connectDb, clearDb, disconnectDb } from '../helpers/db.js';
import { createUser, createProduct } from '../helpers/factories.js';

beforeAll(connectDb);
beforeEach(clearDb);
afterAll(disconnectDb);

describe('GET /api/products', () => {
  it('pagina de 3 em 3 e informa o total de páginas', async () => {
    for (let i = 0; i < 5; i++) await createProduct();
    const p1 = await request(app).get('/api/products');
    expect(p1.status).toBe(200);
    expect(p1.body.products).toHaveLength(3);
    expect(p1.body.pages).toBe(2);

    const p2 = await request(app).get('/api/products?pageNumber=2');
    expect(p2.body.products).toHaveLength(2);
    expect(p2.body.page).toBe(2);
  });

  it('filtra por nome (sem diferenciar maiúsculas) e por categoria', async () => {
    await createProduct({ name: 'Camisa Azul', category: 'Camisas' });
    await createProduct({ name: 'Calça Jeans', category: 'Calças' });

    const porNome = await request(app).get('/api/products?name=camisa');
    expect(porNome.body.products.map((p) => p.name)).toEqual(['Camisa Azul']);

    const porCategoria = await request(app).get('/api/products?category=Calças');
    expect(porCategoria.body.products.map((p) => p.name)).toEqual(['Calça Jeans']);
  });

  it('filtra por faixa de preço e ordena do menor para o maior', async () => {
    await createProduct({ name: 'Barato', price: 10 });
    await createProduct({ name: 'Médio', price: 50 });
    await createProduct({ name: 'Caro', price: 500 });

    const res = await request(app).get('/api/products?min=5&max=100&order=lowest');
    expect(res.body.products.map((p) => p.name)).toEqual(['Barato', 'Médio']);
  });
});

describe('GET /api/products/categories e /:id', () => {
  it('lista categorias distintas', async () => {
    await createProduct({ category: 'A' });
    await createProduct({ category: 'A' });
    await createProduct({ category: 'B' });
    const res = await request(app).get('/api/products/categories');
    expect(res.body.sort()).toEqual(['A', 'B']);
  });

  it('retorna um produto pelo id', async () => {
    const produto = await createProduct({ name: 'Único' });
    const res = await request(app).get(`/api/products/${produto._id}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Único');
  });

  it('retorna 404 para id inexistente', async () => {
    const res = await request(app).get('/api/products/64b64b64b64b64b64b64b64b');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Product Not Found');
  });
});

describe('permissões de criação/edição/remoção', () => {
  it('POST exige login (401 sem token)', async () => {
    const res = await request(app).post('/api/products');
    expect(res.status).toBe(401);
  });

  it('POST nega usuário comum', async () => {
    const { token } = await createUser();
    const res = await request(app).post('/api/products').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('vendedor cria produto de exemplo e depois edita', async () => {
    const { token, user } = await createUser({ isSeller: true });
    const criado = await request(app).post('/api/products').set('Authorization', `Bearer ${token}`);
    expect(criado.status).toBe(200);
    expect(String(criado.body.product.seller)).toBe(String(user._id));

    const editado = await request(app)
      .put(`/api/products/${criado.body.product._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Tênis Pro', price: 299, image: '/i.jpg', category: 'Tênis',
        brand: 'X', countInStock: 7, description: 'Bom',
      });
    expect(editado.status).toBe(200);
    const noBanco = await Product.findById(criado.body.product._id);
    expect(noBanco).toMatchObject({ name: 'Tênis Pro', price: 299, countInStock: 7 });
  });

  it('somente admin remove produto', async () => {
    const produto = await createProduct();
    const vendedor = await createUser({ isSeller: true });
    const admin = await createUser({ isAdmin: true });

    const negado = await request(app)
      .delete(`/api/products/${produto._id}`)
      .set('Authorization', `Bearer ${vendedor.token}`);
    expect(negado.status).toBe(401);

    const ok = await request(app)
      .delete(`/api/products/${produto._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(ok.status).toBe(200);
    expect(await Product.findById(produto._id)).toBeNull();
  });
});

describe('POST /api/products/:id/reviews', () => {
  it('cria avaliação e recalcula média e quantidade', async () => {
    const produto = await createProduct();
    const a = await createUser();
    const b = await createUser();

    await request(app).post(`/api/products/${produto._id}/reviews`)
      .set('Authorization', `Bearer ${a.token}`).send({ rating: 5, comment: 'Ótimo' });
    const res = await request(app).post(`/api/products/${produto._id}/reviews`)
      .set('Authorization', `Bearer ${b.token}`).send({ rating: 3, comment: 'Ok' });
    expect(res.status).toBe(201);

    const atualizado = await Product.findById(produto._id);
    expect(atualizado.numReviews).toBe(2);
    expect(atualizado.rating).toBe(4);
  });

  it('não permite o mesmo usuário avaliar duas vezes (400)', async () => {
    const produto = await createProduct();
    const { token } = await createUser();
    const enviar = () =>
      request(app).post(`/api/products/${produto._id}/reviews`)
        .set('Authorization', `Bearer ${token}`).send({ rating: 4, comment: 'Bom' });
    await enviar();
    const segunda = await enviar();
    expect(segunda.status).toBe(400);
    expect(segunda.body.message).toBe('You already submitted a review');
  });

  it('retorna 404 se o produto não existe', async () => {
    const { token } = await createUser();
    const res = await request(app).post('/api/products/64b64b64b64b64b64b64b64b/reviews')
      .set('Authorization', `Bearer ${token}`).send({ rating: 4, comment: 'x' });
    expect(res.status).toBe(404);
  });
});
