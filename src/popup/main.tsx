import { mount } from '../components/mount';
import { useTrace } from '../sync/useTrace';
import { Popup } from './Popup';
import { useFeatureAlert } from './useFeatureAlert';

function App() {
  const view = useTrace().view;
  return <Popup state={view} featureAlert={useFeatureAlert(view)} />;
}

mount(<App />);
