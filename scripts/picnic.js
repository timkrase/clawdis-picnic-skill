#!/usr/bin/env node

import PicnicClient from 'picnic-api';
import fs from 'fs';
import path from 'path';
import os from 'os';

const AUTH_FILE = path.join(os.homedir(), '.picnic-auth');

// Config from env
const EMAIL = process.env.PICNIC_EMAIL;
const PASSWORD = process.env.PICNIC_PASSWORD;
const COUNTRY = process.env.PICNIC_COUNTRY || 'DE';

async function getClient() {
  // Try to load cached auth
  let authKey = null;
  if (fs.existsSync(AUTH_FILE)) {
    try {
      const cached = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
      if (cached.authKey && cached.email === EMAIL) {
        authKey = cached.authKey;
      }
    } catch (e) {}
  }

  const client = new PicnicClient({
    countryCode: COUNTRY,
    authKey: authKey
  });

  // If no cached auth or it's invalid, login
  if (!authKey) {
    if (!EMAIL || !PASSWORD) {
      console.error('Error: PICNIC_EMAIL and PICNIC_PASSWORD must be set');
      process.exit(1);
    }
    try {
      const result = await client.login(EMAIL, PASSWORD);
      // Cache the auth key
      fs.writeFileSync(AUTH_FILE, JSON.stringify({
        authKey: result.authKey,
        email: EMAIL,
        timestamp: Date.now()
      }));
    } catch (e) {
      console.error('Login failed:', e.message);
      process.exit(1);
    }
  }

  return client;
}

async function search(query) {
  const client = await getClient();
  try {
    const results = await client.search(query);
    
    if (!results || results.length === 0) {
      console.log(`No products found for "${query}"`);
      return;
    }

    console.log(`🔍 Search results for "${query}":\n`);
    
    results.slice(0, 10).forEach((item, i) => {
      const price = item.display_price ? `€${(item.display_price / 100).toFixed(2)}` : '?';
      const unit = item.unit_quantity || '';
      console.log(`${i + 1}. [${item.id}] ${item.name}`);
      console.log(`   ${price} | ${unit}`);
      console.log('');
    });
  } catch (e) {
    // Auth might be invalid, try re-login
    if (fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
    console.error('Error:', e.message);
  }
}

async function addToCart(productId, count = 1) {
  const client = await getClient();
  try {
    const cart = await client.addProductToShoppingCart(productId, parseInt(count));
    console.log(`✅ Added ${count}x product ${productId} to cart`);
    showCartSummary(cart);
  } catch (e) {
    if (fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
    console.error('Error:', e.message);
  }
}

async function removeFromCart(productId, count = 1) {
  const client = await getClient();
  try {
    const cart = await client.removeProductFromShoppingCart(productId, parseInt(count));
    console.log(`🗑️ Removed ${count}x product ${productId} from cart`);
    showCartSummary(cart);
  } catch (e) {
    if (fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
    console.error('Error:', e.message);
  }
}

async function viewCart() {
  const client = await getClient();
  try {
    const cart = await client.getShoppingCart();
    showCart(cart);
  } catch (e) {
    if (fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
    console.error('Error:', e.message);
  }
}

async function clearCart() {
  const client = await getClient();
  try {
    await client.clearShoppingCart();
    console.log('🗑️ Cart cleared');
  } catch (e) {
    if (fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
    console.error('Error:', e.message);
  }
}

function showCartSummary(cart) {
  if (!cart) return;
  const total = cart.total_price ? `€${(cart.total_price / 100).toFixed(2)}` : '?';
  const items = cart.total_count || 0;
  console.log(`\n🛒 Cart: ${items} items | Total: ${total}`);
}

function showCart(cart) {
  if (!cart) {
    console.log('🛒 Cart is empty');
    return;
  }

  console.log('🛒 Shopping Cart:\n');
  
  if (cart.items && cart.items.length > 0) {
    cart.items.forEach(item => {
      // Navigate nested structure
      const articles = item.items || [item];
      articles.forEach(article => {
        if (article.name) {
          const price = article.display_price ? `€${(article.display_price / 100).toFixed(2)}` : '';
          const qty = article.decorators?.find(d => d.type === 'QUANTITY')?.quantity || 1;
          console.log(`  ${qty}x ${article.name} ${price}`);
        }
      });
    });
  }

  showCartSummary(cart);
}

// Main CLI
const [,, cmd, ...args] = process.argv;

switch (cmd) {
  case 'search':
    if (!args[0]) {
      console.log('Usage: picnic.js search <query>');
      process.exit(1);
    }
    search(args.join(' '));
    break;

  case 'add':
    if (!args[0]) {
      console.log('Usage: picnic.js add <product_id> [count]');
      process.exit(1);
    }
    addToCart(args[0], args[1] || 1);
    break;

  case 'remove':
    if (!args[0]) {
      console.log('Usage: picnic.js remove <product_id> [count]');
      process.exit(1);
    }
    removeFromCart(args[0], args[1] || 1);
    break;

  case 'cart':
    viewCart();
    break;

  case 'clear':
    clearCart();
    break;

  default:
    console.log(`Picnic CLI 🛒

Usage: picnic.js <command> [args]

Commands:
  search <query>        Search for products
  add <id> [count]      Add product to cart
  remove <id> [count]   Remove product from cart
  cart                  View shopping cart
  clear                 Clear shopping cart

Examples:
  picnic.js search "milch"
  picnic.js add s1234567 2
  picnic.js cart
`);
}
