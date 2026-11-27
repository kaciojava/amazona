// "Fábricas": criam dados prontos (usuário, produto, pedido) para os testes.
import bcrypt from 'bcryptjs';
import User from '../../backend/models/userModel.js';
import Product from '../../backend/models/productModel.js';
import { generateToken } from '../../backend/utils.js';

let counter = 0;

export async function createUser(overrides = {}) {
  counter += 1;
  const user = await User.create({
    name: `Usuario ${counter}`,
    email: `usuario${counter}@teste.com`,
    password: bcrypt.hashSync('1234', 8),
    isAdmin: false,
    isSeller: false,
    ...overrides,
  });
  return { user, token: generateToken(user) };
}

export async function createProduct(overrides = {}) {
  counter += 1;
  return Product.create({
    name: `Produto ${counter}`,
    image: '/images/p1.jpg',
    brand: 'Marca',
    category: 'Camisas',
    description: 'Descrição',
    price: 100,
    countInStock: 10,
    rating: 0,
    numReviews: 0,
    ...overrides,
  });
}

export function orderBody(product, overrides = {}) {
  return {
    orderItems: [
      {
        name: product.name,
        qty: 2,
        image: product.image,
        price: product.price,
        product: product._id,
      },
    ],
    shippingAddress: {
      fullName: 'Fulano de Tal',
      address: 'Rua A, 10',
      city: 'Recife',
      postalCode: '50000-000',
      country: 'Brasil',
    },
    paymentMethod: 'PayPal',
    itemsPrice: product.price * 2,
    shippingPrice: 10,
    taxPrice: 15,
    totalPrice: product.price * 2 + 25,
    ...overrides,
  };
}
