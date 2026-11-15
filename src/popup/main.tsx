import { mount } from '../components/mount';
import { useTrace } from '../sync/useTrace';
import { Popup } from './Popup';

function App() {
  return <Popup state={useTrace().view} />;
}

mount(<App />);
