import React,{useState} from 'react';
import {Eye,EyeOff} from 'lucide-react';
import './password-field.css';

type PasswordFieldProps={
  id:string;
  label:string;
  value:string;
  onChange:(value:string)=>void;
  minLength:number;
  autoComplete?:'current-password'|'new-password';
};

/** Accessible password visibility control. The input value is never modified on toggle. */
export function PasswordField({id,label,value,onChange,minLength,autoComplete}:PasswordFieldProps){
  const [visible,setVisible]=useState(false);
  return <div className="auth-password-field">
    <label htmlFor={id}>{label}</label>
    <div className="auth-password-wrap">
      <input id={id} type={visible?'text':'password'} required minLength={minLength}
        autoComplete={autoComplete} value={value} onChange={e=>onChange(e.target.value)}/>
      <button type="button" className="auth-password-eye"
        aria-label={id==='confirm-password'?(visible?'নিশ্চিতকরণ লুকান':'নিশ্চিতকরণ দেখান'):(visible?'গোপন লেখা লুকান':'গোপন লেখা দেখান')}
        aria-controls={id}
        aria-pressed={visible}
        title={visible?'পাসওয়ার্ড লুকান':'পাসওয়ার্ড দেখান'}
        onClick={()=>setVisible(v=>!v)}>
        {visible?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}
      </button>
    </div>
  </div>;
}
