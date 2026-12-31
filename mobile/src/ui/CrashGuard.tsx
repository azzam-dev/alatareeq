import { Component, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { cutOpening, openingReady } from '../services/opening';
import { store } from '../state/store';
import { Btn } from './parts';
import { Text } from './Text';
import { S } from './theme';

/** خطأ في شاشة وحدة كان يفضّي التطبيق كله بدون كلام ولا مخرج */
export class CrashGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    store.flush();
    openingReady();
    cutOpening();
  }

  private reopen = () => {
    if (Platform.OS === 'web') window.location.reload();
    else this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={[S.screen, { justifyContent: 'center', padding: 24, gap: 14 }]}>
        <Text style={S.h2}>صار خطأ. أغراضك محفوظة.</Text>
        <Btn title="افتح من جديد" kind="primary" onPress={this.reopen} />
      </View>
    );
  }
}
