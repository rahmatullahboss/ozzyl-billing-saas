/* Isolated test fixture; this module is never mounted by the production app. */
import React from 'react';
import {createRoot} from 'react-dom/client';
import './brand-tokens.css';
import './style.css';
import './brand-theme.css';
import {ExpenseManagement} from './ExpenseManagement.js';

createRoot(document.getElementById('expense-fixture-root')!).render(
  <ExpenseManagement shopId="fixture-shop" shopName="QA দোকান"
    active={new URLSearchParams(location.search).get('active')!=='0'}/>
);
