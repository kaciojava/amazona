// TESTES UNITÁRIOS dos modelos (schemas do Mongoose).
// validateSync() valida as regras do schema SEM precisar de banco de dados.
import { describe, it, expect } from 'vitest';
import User from '../../backend/models/userModel.js';
import Product from '../../backend/models/productModel.js';
import Order from '../../backend/models/orderModel.js';

describe('User model', () => {
  it('exige name, email e password', () => {
    const erro = new User({}).validateSync();
    expect(Object.keys(erro.errors)).toEqual(
      expect.arrayContaining(['name', 'email', 'password'])
    );
  });

  it('usa isAdmin=false e isSeller=false por padrão', () => {
    const user = new User({ name: 'A', email: 'a@a.com', password: 'x' });
    expect(user.isAdmin).toBe(false);
    expect(user.isSeller).toBe(false);
    expect(user.validateSync()).toBeUndefined();
  });

  it('inicia a avaliação do vendedor em 0', () => {
    const user = new User({ name: 'A', email: 'a@a.com', password: 'x' });
    expect(user.seller.rating).toBe(0);
    expect(user.seller.numReviews).toBe(0);
  });
});

describe('Product model', () => {
  it('exige os campos obrigatórios', () => {
    const erro = new Product({}).validateSync();
    expect(Object.keys(erro.errors)).toEqual(
      expect.arrayContaining(['name', 'image', 'brand', 'category', 'description', 'price', 'countInStock'])
    );
  });

  it('rejeita preço que não seja número', () => {
    const erro = new Product({ price: 'abc' }).validateSync();
    expect(erro.errors.price).toBeDefined();
  });
});

describe('Order model', () => {
  it('exige endereço, forma de pagamento, preços e usuário', () => {
    const erro = new Order({}).validateSync();
    expect(Object.keys(erro.errors)).toEqual(
      expect.arrayContaining([
        'paymentMethod',
        'itemsPrice',
        'shippingPrice',
        'taxPrice',
        'totalPrice',
        'user',
        'shippingAddress.fullName',
      ])
    );
  });

  it('começa como não pago e não entregue', () => {
    const order = new Order({});
    expect(order.isPaid).toBe(false);
    expect(order.isDelivered).toBe(false);
  });
});
