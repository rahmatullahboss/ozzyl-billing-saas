import {Capacitor} from '@capacitor/core';

/**
 * Feature detection is independent of Bluetooth Classic. Some Android devices
 * use OS print services (USB/Wi-Fi/vendor) without a paired SPP printer.
 * Only offer native system print when our registered Android bridge exists.
 */
export const androidSystemPrintAvailable=()=>
  Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('OzzylSystemPrint');
