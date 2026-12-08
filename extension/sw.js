import {PackStore} from './lib/store.js';
import {createMessageHandler} from './lib/messages.js';

const store = new PackStore();
const handle = createMessageHandler({store, runtimeId: chrome.runtime.id});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  handle(message, sender).then(respond, () => respond({status: 'error', courseInstalled: false}));
  return true;
});
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
