import { Text, View } from 'react-native'
import { Avatar, Info, Page, S } from '../../src/ui'
import { ME, modeLabel } from '../../src/client'
export default function Account() {
  return (
    <Page>
      <Text style={S.eyebrow}>PREVIEW PROFILE</Text>
      <Text style={S.h1}>Account</Text>
      <View style={[S.card, S.row]}>
        <Avatar name={ME} size={43} />
        <View style={S.grow}>
          <Text style={S.h3}>{ME}</Text>
          <Text style={S.muted}>Demo analyst · Unverified identity</Text>
        </View>
      </View>
      <Info
        text={
          modeLabel +
          '. This prototype does not authenticate individual users. Never use customer data or real case evidence.'
        }
      />
      <View style={S.card}>
        <Text style={S.h2}>Production readiness</Text>
        <Text style={S.body}>
          Individual authenticated accounts, tenant and role permissions, secure token storage, verified audit
          authors, and private notifications are required before deployment.
        </Text>
      </View>
    </Page>
  )
}
