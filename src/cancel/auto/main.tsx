import { mount } from '../../components/mount';
import { AutoCancel } from './AutoCancel';

const sub = new URLSearchParams(location.search).get('sub');
mount(<AutoCancel subscriptionId={sub && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null} />);
