import { app } from './app.js';
import { config } from './config.js';

app.listen(config.PORT, () => {
  console.log(`Krikbuzz Live API listening on port ${config.PORT}`);
});

