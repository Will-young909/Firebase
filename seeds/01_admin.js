const bcrypt = require('bcryptjs');

exports.seed = async function (knex) {
  const senhaHash = await bcrypt.hash('admin123', 10);

  await knex('admins').insert([
    {
      id: 'admin-001',
      nome: 'Administrador',
      email: 'admin@regimath.com',
      senha: senhaHash,
      role: 'superadmin',
    },
  ]);
};
