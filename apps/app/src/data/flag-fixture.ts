export type WidgetFlags = Readonly<Record<string, boolean>>;

export interface WidgetFlagProvider {
  getFlags(destinationId: string): Promise<WidgetFlags>;
}

export const fixtureFlagProvider: WidgetFlagProvider = {
  async getFlags(destinationId) {
    void [destinationId];
    return {};
  },
};
