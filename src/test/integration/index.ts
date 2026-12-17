import Mocha from 'mocha';

export async function run(): Promise<void> {
    const mocha = new Mocha({ ui: 'bdd', timeout: 180_000, color: false, reporter: 'spec' });
    mocha.suite.emit(Mocha.Suite.constants.EVENT_FILE_PRE_REQUIRE, globalThis, 'extension.test', mocha);
    await import('./extension.test.js');
    const failures = await new Promise<number>(resolveRun => mocha.run(resolveRun));
    if (failures > 0) {
        throw new Error(`${failures} integration test${failures === 1 ? '' : 's'} failed`);
    }
}
