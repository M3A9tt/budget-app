import './finance-pilot.css';
import AppErrorBoundary from './AppErrorBoundary.jsx';
import React from 'react';
import ReactDOM from 'react-dom/client';
import MiniApp from './MiniApp.jsx';
import './byurdzhet-theme.css';
// С 5.2 архивный вид (?classic=1) снят. App.jsx остаётся в репозитории как исходник для тестов хранилища.
ReactDOM.createRoot(document.getElementById('root')).render(<AppErrorBoundary><React.StrictMode><MiniApp/></React.StrictMode></AppErrorBoundary>);
