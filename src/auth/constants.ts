export const jwtConstants = {
  secret: process.env['JWT_SECRET'] ?? 'dev-secret-change-in-prod',
  expiresIn: '1h',
} as const;
