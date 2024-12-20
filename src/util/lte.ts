import { promisify } from "util";
import { exec } from 'child_process';
import { promiseWithTimeout } from "util/index";
import {promises as dns} from 'dns';

export const promiseExec = promisify(exec);
export async function isLTEServiceEnabled() {
    try {
        await promiseExec('systemctl is-enabled lte');
        return true;
    } catch(e) {
        return false;
    }
}

export async function isLTEHealthy() {
    try {
        await promiseWithTimeout(dns.resolve('hivemapper.com'), 10000);
    } catch(e: any) {
        console.log('LTE health check failed');
        return false;
    }

    return true;
}