import { startPostgres } from '../src/local-postgres.ts';

export default function setup() {
  return startPostgres();
}
