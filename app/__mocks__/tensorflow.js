module.exports = {
  loadLayersModel: jest.fn(() => Promise.resolve({
    predict: jest.fn(() => ({
      dataSync: jest.fn(() => [0.8])
    }))
  })),
  tensor2d: jest.fn(() => ({
    dispose: jest.fn()
  })),
  dispose: jest.fn()
};
