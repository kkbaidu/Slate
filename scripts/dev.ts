import { prepareDatabase } from '@slate/db';
import { runStack } from './stack.ts';

await runStack({ database: 'slate_dev', webPort: 5200, apiPort: 5201, web: 'dev', prepare: () => prepareDatabase('slate_dev') });
