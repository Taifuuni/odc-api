// __mocks__/node-persist.js
module.exports = {
  create: jest.fn(() => {
    console.log('create');
    let store: Record<string, string> = {};
    return {
      init: jest.fn(() => Promise.resolve()),
      setItem: jest.fn((key, value) => {
        console.log('setItem', key, value);
        store[key] = value;
        return Promise.resolve();
      }),
      getItem: jest.fn((key) => Promise.resolve(store[key])),
      del: jest.fn((key) => {
        console.log('del', key);
        delete store[key];
        return Promise.resolve();
      }),
      clear: jest.fn(() => {
        console.log('clear');
        store = {};
        return Promise.resolve();
      }),
      keys: jest.fn(() => {
        console.log('keys');
        return Promise.resolve(Object.keys(store));
      }),
    };
  }),
};

