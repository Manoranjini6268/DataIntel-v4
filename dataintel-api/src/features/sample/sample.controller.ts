import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthContext, CurrentAuth } from '../../common/auth/auth-context';
import { SampleService } from './sample.service';

@ApiTags('Getting started')
@Controller('getting-started')
export class SampleController {
  constructor(private readonly sample: SampleService) {}

  @Get()
  @ApiOperation({ summary: 'Which setup steps this workspace has done, and whether there is a sample to try' })
  progress(@CurrentAuth() auth: AuthContext) {
    return this.sample.progress(auth);
  }

  @Post('sample')
  @HttpCode(200)
  @ApiOperation({ summary: "Switch to the user's own sample workspace, creating it the first time" })
  open(@CurrentAuth() auth: AuthContext) {
    return this.sample.open(auth);
  }

  @Post('sample/leave')
  @HttpCode(200)
  leave(@CurrentAuth() auth: AuthContext) {
    return this.sample.leave(auth);
  }

  @Delete('sample')
  remove(@CurrentAuth() auth: AuthContext) {
    return this.sample.remove(auth);
  }
}
