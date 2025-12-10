module.exports = jest.fn(function () {
  return {
    range: jest.fn(() => []),
    within: jest.fn(() => []),
  };
});
